import {
  hasRuleBox,
  other,
  type AttackSlotDefinition,
  type CardDefinition,
  type RuleTag,
  type SeatId,
} from "./content.js";
import type { EnergyAttributeCode as Energy } from "./identity.js";
import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import { board, definition, pokemon, remainingPrizes } from "../state/board.js";
import { queryEffectiveEnergyUnits } from "../modifiers/active.js";
import { queryEffectiveAttackCost } from "../modifiers/stats.js";

type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;

/** Matches a definition, or the current form returned by pokemon(state, entity). */
export type CardPredicate =
  | { kind: "category"; value: CardDefinition["category"] }
  | { kind: "basic" | "hasRuleBox"; value: boolean }
  | { kind: "stage"; value: NonNullable<Pokemon["stage"]> }
  | { kind: "attribute"; value: Energy }
  | { kind: "hasTrait" | "excludeTrait"; value: RuleTag }
  | { kind: "name" | "namePrefix"; value: string }
  | { kind: "all" | "any"; predicates: CardPredicate[] }
  | { kind: "not"; predicate: CardPredicate };

export function matchesCardPredicate(def: CardDefinition, pred: CardPredicate): boolean {
  switch (pred.kind) {
    case "all":
      return pred.predicates.every((p) => matchesCardPredicate(def, p));
    case "any":
      return pred.predicates.some((p) => matchesCardPredicate(def, p));
    case "not":
      return !matchesCardPredicate(def, pred.predicate);
    case "category":
      return def.category === pred.value;
    case "basic":
      return "basic" in def && def.basic === pred.value;
    case "stage":
      return (
        def.category === "pokemon" &&
        (def.stage ?? (def.basic ? "basic" : undefined)) === pred.value
      );
    case "attribute":
      return def.category === "pokemon" && def.attribute === pred.value;
    case "hasRuleBox":
      return hasRuleBox(def) === pred.value;
    case "hasTrait":
      return !!def.ruleTags?.includes(pred.value);
    case "excludeTrait":
      return !def.ruleTags?.includes(pred.value);
    case "name":
      return def.name === pred.value;
    case "namePrefix":
      return def.name.startsWith(pred.value);
  }
}

type UnitScope = "self" | "opponent_active" | "both_active" | "own_board";
export type ValueExpr =
  | { kind: "const"; value: number }
  | { kind: "add"; terms: ValueExpr[] }
  | { kind: "mul"; factor: number; expr: ValueExpr }
  | { kind: "if"; cond: ValueCondition; then: ValueExpr; else?: ValueExpr }
  | { kind: "attached_energy_units"; scope: UnitScope; attribute?: Energy }
  | { kind: "attached_energy_cards"; scope: "self" | "own_board"; name?: string }
  | { kind: "damage_counters"; scope: "self" }
  | { kind: "bench_count"; scope: "own" | "opponent" | "both" }
  | { kind: "taken_prizes"; scope: "opponent" }
  | { kind: "hand_cards"; scope: "opponent"; predicate?: CardPredicate }
  | { kind: "surplus_energy" };

export type ValueCondition =
  | { kind: "opponent_active_matches"; predicate: CardPredicate }
  | { kind: "own_stadium" }
  | { kind: "gte"; expr: ValueExpr; min: number };

export interface ValueContext {
  user: InPlayEntityRecord;
  /** The declared attack, not the copied body providing the damage text. */
  declared: AttackSlotDefinition;
  seat: SeatId;
}

function energyHosts(s: MatchState, { user, seat }: ValueContext, scope: UnitScope) {
  switch (scope) {
    case "self":
      return [user];
    case "opponent_active":
      return [s.players[other(seat)].active!];
    case "both_active":
      return [user, s.players[other(seat)].active!];
    case "own_board":
      return board(s.players[seat]);
  }
}

function countUnits(s: MatchState, ctx: ValueContext, scope: UnitScope, attribute?: Energy) {
  return energyHosts(s, ctx, scope).reduce((n, host) => {
    const units = queryEffectiveEnergyUnits(s, host);
    return (
      n +
      (attribute === undefined ? units.length : units.filter((u) => u.includes(attribute)).length)
    );
  }, 0);
}

function countEnergyCards(
  s: MatchState,
  ctx: ValueContext,
  scope: "self" | "own_board",
  name?: string,
) {
  // Count physical cards in their current attached role, irrespective of suppression or unit count.
  return energyHosts(s, ctx, scope).reduce(
    (n, host) =>
      n +
      host.attachments.filter(
        (a) =>
          (a.role === "basic_energy" || a.role === "special_energy") &&
          (name === undefined || definition(s, a.card).name === name),
      ).length,
    0,
  );
}

function meets(s: MatchState, ctx: ValueContext, cond: ValueCondition): boolean {
  switch (cond.kind) {
    case "opponent_active_matches":
      return matchesCardPredicate(pokemon(s, s.players[other(ctx.seat)].active!), cond.predicate);
    case "own_stadium":
      return s.stadium?.owner === ctx.seat;
    case "gte":
      return evaluateValueExpr(s, ctx, cond.expr) >= cond.min;
  }
}

export function evaluateValueExpr(s: MatchState, ctx: ValueContext, expr: ValueExpr): number {
  const own = s.players[ctx.seat],
    opponent = s.players[other(ctx.seat)];
  switch (expr.kind) {
    case "const":
      return expr.value;
    case "add":
      return expr.terms.reduce((n, t) => n + evaluateValueExpr(s, ctx, t), 0);
    case "mul":
      return expr.factor * evaluateValueExpr(s, ctx, expr.expr);
    case "if": {
      if (meets(s, ctx, expr.cond)) return evaluateValueExpr(s, ctx, expr.then);
      return expr.else ? evaluateValueExpr(s, ctx, expr.else) : 0;
    }
    case "attached_energy_units":
      return countUnits(s, ctx, expr.scope, expr.attribute);
    case "attached_energy_cards":
      return countEnergyCards(s, ctx, expr.scope, expr.name);
    case "damage_counters":
      return ctx.user.damageCounters;
    case "bench_count": {
      if (expr.scope === "both") return own.bench.length + opponent.bench.length;
      return expr.scope === "own" ? own.bench.length : opponent.bench.length;
    }
    case "taken_prizes":
      return Math.max(0, s.config.rules.prizeCount - remainingPrizes(opponent));
    case "hand_cards": {
      const pred = expr.predicate;
      return pred
        ? opponent.hand.filter((card) => matchesCardPredicate(definition(s, card), pred)).length
        : opponent.hand.length;
    }
    case "surplus_energy":
      return (
        queryEffectiveEnergyUnits(s, ctx.user).length -
        queryEffectiveAttackCost(s, ctx.user, ctx.declared).length
      );
  }
}

/** Legacy data shape, retained for existing content. */
export type LegacyDamageBonus =
  | { kind: "self_energy" | "own_board_energy"; attribute: Energy; per: number }
  | { kind: "opponent_taken_prizes"; per: number }
  | { kind: "opponent_trait"; trait: RuleTag; damage: number }
  | { kind: "own_stadium"; damage: number }
  | { kind: "own_attached_named"; name: string; per: number }
  | {
      kind:
        | "self_counters"
        | "both_benches"
        | "opponent_bench"
        | "opponent_energy"
        | "both_active_energy";
      per: number;
    }
  | { kind: "opponent_hand_trainers"; per: number }
  | { kind: "extra_energy"; units: number; damage: number };

const constant = (value: number): ValueExpr => ({ kind: "const", value });
const per = (factor: number, expr: ValueExpr): ValueExpr => ({ kind: "mul", factor, expr });
const when = (cond: ValueCondition, value: number): ValueExpr => ({
  kind: "if",
  cond,
  then: constant(value),
});

function compileBonus(bonus: LegacyDamageBonus): ValueExpr {
  switch (bonus.kind) {
    case "own_attached_named":
      return per(bonus.per, {
        kind: "attached_energy_cards",
        scope: "own_board",
        name: bonus.name,
      });
    case "own_board_energy":
      return per(bonus.per, {
        kind: "attached_energy_units",
        scope: "own_board",
        attribute: bonus.attribute,
      });
    case "self_energy":
      return per(bonus.per, {
        kind: "attached_energy_units",
        scope: "self",
        attribute: bonus.attribute,
      });
    case "opponent_energy":
      return per(bonus.per, { kind: "attached_energy_units", scope: "opponent_active" });
    case "both_active_energy":
      return per(bonus.per, { kind: "attached_energy_units", scope: "both_active" });
    case "opponent_taken_prizes":
      return per(bonus.per, { kind: "taken_prizes", scope: "opponent" });
    case "opponent_trait":
      return when(
        { kind: "opponent_active_matches", predicate: { kind: "hasTrait", value: bonus.trait } },
        bonus.damage,
      );
    case "own_stadium":
      return when({ kind: "own_stadium" }, bonus.damage);
    case "self_counters":
      return per(bonus.per, { kind: "damage_counters", scope: "self" });
    case "opponent_bench":
      return per(bonus.per, { kind: "bench_count", scope: "opponent" });
    case "both_benches":
      return per(bonus.per, { kind: "bench_count", scope: "both" });
    case "opponent_hand_trainers":
      return per(bonus.per, {
        kind: "hand_cards",
        scope: "opponent",
        predicate: { kind: "category", value: "trainer" },
      });
    case "extra_energy":
      return when(
        { kind: "gte", expr: { kind: "surplus_energy" }, min: bonus.units },
        bonus.damage,
      );
  }
}

/** Unlike a directly authored damageExpr (a delta), this evaluates to the full legacy base damage. */
export function compileLegacyDamageBonus(
  baseDamage: number,
  bonus: NonNullable<AttackSlotDefinition["damageBonus"]>,
): ValueExpr {
  return { kind: "add", terms: [constant(baseDamage), compileBonus(bonus)] };
}

function readsOpponentHand(expr: ValueExpr): boolean {
  switch (expr.kind) {
    case "hand_cards":
      return true;
    case "add":
      return expr.terms.some(readsOpponentHand);
    case "mul":
      return readsOpponentHand(expr.expr);
    case "if":
      return (
        (expr.cond.kind === "gte" && readsOpponentHand(expr.cond.expr)) ||
        readsOpponentHand(expr.then) ||
        (expr.else !== undefined && readsOpponentHand(expr.else))
      );
    case "const":
    case "attached_energy_units":
    case "attached_energy_cards":
    case "damage_counters":
    case "bench_count":
    case "taken_prizes":
    case "surplus_energy":
      return false;
  }
}

export function needsOpponentHandInspection(move: AttackSlotDefinition): boolean {
  return (
    move.damageBonus?.kind === "opponent_hand_trainers" ||
    (!!move.damageExpr && readsOpponentHand(move.damageExpr))
  );
}
