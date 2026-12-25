import { other, type AttackSlotDefinition, type RuleTag, type SeatId } from "./content.js";
import type { EnergyAttributeCode as Energy } from "./identity.js";
import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import { board, definition, pokemon, remainingPrizes } from "../state/board.js";
import { queryEffectiveEnergyUnits } from "../modifiers/active.js";
import {
  movedToActiveThisTurn,
  queryEffectiveAttackCost,
  queryEffectiveRetreat,
} from "../modifiers/stats.js";

import { matchesCardPredicate, type CardPredicate } from "./predicate.js";
export { matchesCardPredicate, type CardPredicate } from "./predicate.js";

type UnitScope = "self" | "opponent_active" | "both_active" | "own_board" | "opponent_board";
type Side = "self" | "opponent";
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
  | {
      kind: "zone_cards";
      side: Side;
      zone: "hand" | "deck" | "discard" | "lost_zone";
      predicate?: CardPredicate;
    }
  | {
      kind: "board_count";
      side: Side;
      zone: "active" | "bench" | "board";
      predicate?: CardPredicate;
    }
  | { kind: "effective_retreat"; scope: "opponent_active" }
  | { kind: "surplus_energy" };

export type BoardMatchCondition = {
  kind: "board_matches";
  side: Side;
  zone: "active" | "bench" | "board";
  predicate?: CardPredicate;
  min?: number;
};
export type ValueCondition =
  | BoardMatchCondition
  | { kind: "opponent_active_matches"; predicate: CardPredicate }
  | { kind: "own_stadium" }
  | { kind: "moved_to_active_this_turn" }
  | { kind: "lost_on_last_opponent_turn"; byAttackDamage?: boolean; predicate?: CardPredicate }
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
    case "opponent_board":
      return board(s.players[other(seat)]);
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

// Confirmed knockouts are public history. Checkup belongs to neither turn.
export function lostOnLastOpponentTurn(
  s: MatchState,
  seat: SeatId,
  cond?: { byAttackDamage?: boolean; predicate?: CardPredicate },
): boolean {
  const opponent = other(seat);
  const start = s.events.findLastIndex(
    (e) => e.type === "window" && e.window === "T0" && e.turn === s.turn - 1 && e.seat === opponent,
  );
  if (start < 0) return false;
  for (let i = start + 1; i < s.events.length; i++) {
    const e = s.events[i]!;
    if (e.type === "window" && (e.window === "Z" || e.window === "T0")) break;
    if (
      e.type === "knockout" &&
      e.seat === seat &&
      e.origin !== "checkup" &&
      (cond?.byAttackDamage === undefined || !!e.byAttackDamage === cond.byAttackDamage) &&
      (!cond?.predicate || matchesCardPredicate(definition(s, e.card), cond.predicate))
    )
      return true;
  }
  return false;
}
function meets(s: MatchState, ctx: ValueContext, cond: ValueCondition): boolean {
  switch (cond.kind) {
    case "opponent_active_matches": {
      const active = s.players[other(ctx.seat)].active;
      return !!active && matchesCardPredicate(pokemon(s, active), cond.predicate, active);
    }
    case "board_matches":
      return matchesBoardCondition(s, ctx.seat, cond);
    case "own_stadium":
      return s.stadium?.owner === ctx.seat;
    case "moved_to_active_this_turn":
      return movedToActiveThisTurn(s, ctx.user);
    case "lost_on_last_opponent_turn":
      return lostOnLastOpponentTurn(s, ctx.seat, cond);
    case "gte":
      return evaluateValueExpr(s, ctx, cond.expr) >= cond.min;
  }
}

function countZoneCards(
  s: MatchState,
  ctx: ValueContext,
  expr: Extract<ValueExpr, { kind: "zone_cards" }>,
) {
  const p = s.players[expr.side === "self" ? ctx.seat : other(ctx.seat)];
  const cards = expr.zone === "lost_zone" ? p.lostZone : p[expr.zone];
  const pred = expr.predicate;
  return pred
    ? cards.filter((card) => matchesCardPredicate(definition(s, card), pred)).length
    : cards.length;
}

function countBoard(
  s: MatchState,
  seat: SeatId,
  expr: Omit<Extract<ValueExpr, { kind: "board_count" }>, "kind">,
) {
  const p = s.players[expr.side === "self" ? seat : other(seat)];
  const hosts =
    expr.zone === "board" ? board(p) : expr.zone === "bench" ? p.bench : p.active ? [p.active] : [];
  const pred = expr.predicate;
  return pred
    ? hosts.filter((host) => matchesCardPredicate(pokemon(s, host), pred, host)).length
    : hosts.length;
}

export function matchesBoardCondition(
  s: MatchState,
  seat: SeatId,
  cond: BoardMatchCondition,
): boolean {
  return countBoard(s, seat, cond) >= (cond.min ?? 1);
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
    case "hand_cards":
      return countZoneCards(s, ctx, {
        ...expr,
        kind: "zone_cards",
        side: "opponent",
        zone: "hand",
      });
    case "zone_cards":
      return countZoneCards(s, ctx, expr);
    case "board_count":
      return countBoard(s, ctx.seat, expr);
    case "effective_retreat":
      return opponent.active ? queryEffectiveRetreat(s, opponent.active) : 0;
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
    case "zone_cards": // Counts expose only aggregate values, never inspect individual hidden cards.
    case "board_count":
    case "effective_retreat":
    case "surplus_energy":
      return false;
  }
}

export function needsOpponentHandInspection(move: AttackSlotDefinition): boolean {
  return (
    move.damageBonus?.kind === "opponent_hand_trainers" ||
    (!!move.damageExpr && readsOpponentHand(move.damageExpr)) ||
    (typeof move.coinDamage?.count === "object" && readsOpponentHand(move.coinDamage.count))
  );
}
