import * as content from "../domain/content.js";
import type { EnergyAttributeCode as Energy } from "../domain/identity.js";
import type { ConditionSpec } from "../conditions/index.js";
import { matchesCardPredicate, type CardPredicate } from "../domain/predicate.js";
import type { Position as S, InPlayEntityRecord as E } from "../state/model.js";
import { board, definition, pokemon, remainingPrizes } from "../state/board.js";
import * as active from "./active.js";
import { queryEffectiveAbilities } from "./abilities.js";

type HostTarget = { scope: "self" | "own_board" | "both_boards"; target?: CardPredicate };
type ScopedDelta = HostTarget & { delta: number; nonStacking?: boolean };
type WeaknessProtection = { target?: CardPredicate; blockedByAbilityProtection?: boolean };

/** Pure query-time declarations. Values never get materialized in Position.modifiers. */
export type StaticModifierSpec =
  | {
      kind: "damage_out";
      amount: number;
      scope: "self" | "own_board";
      attacker?: CardPredicate;
      defender?: CardPredicate;
      opponentActiveOnly?: boolean;
      nonStacking?: boolean;
    }
  | {
      kind: "damage_in";
      delta: number;
      scope: "self" | "own_board";
      defender?: CardPredicate;
      attacker?: CardPredicate;
      opponentAttackOnly?: boolean;
      nonStacking?: boolean;
    }
  | (ScopedDelta & { kind: "max_hp"; perAttachedEnergy?: Energy })
  | (ScopedDelta & { kind: "retreat_delta"; activeOnly?: boolean })
  | { kind: "retreat_free"; scope: "self" | "own_board"; target?: CardPredicate }
  | { kind: "waive_attack_cost"; scope: "self"; minLostZone?: number; attackId?: string }
  | {
      kind: "reduce_colorless_cost";
      scope: "self" | "own_board";
      target?: CardPredicate;
      attackId?: string;
      by: "const" | "opponent_taken_prizes" | "opponent_board_matching";
      amount?: number;
      match?: CardPredicate;
      nonStacking?: boolean;
    }
  | (WeaknessProtection & { kind: "remove_weakness"; scope: HostTarget["scope"] })
  | (WeaknessProtection & {
      kind: "override_weakness";
      scope: "opponent_board" | "both_boards";
      attribute: Energy;
      factor: number;
    })
  | {
      kind: "bench_limit";
      limit: number;
      scope: "both_boards" | "own_board";
      requiresOwnBoardMatch?: CardPredicate;
    }
  | { kind: "tool_limit"; limit: number; scope: "self" | "own_board"; target?: CardPredicate }
  | (HostTarget & {
      kind: "immune_conditions";
      conditions: ConditionSpec["kind"][];
      cureExisting?: true;
    });

type Kind = StaticModifierSpec["kind"];
type Spec<K extends Kind> = Extract<StaticModifierSpec, { kind: K }>;
type Source = { seat: content.SeatId; host?: E; id: string; ability?: true };
type Entry<K extends Kind> = { source: Source; spec: Spec<K> };

function hasAbilityModifier(a: content.AbilitySlotDefinition | undefined, kind: Kind) {
  return !!a?.staticModifiers?.some((spec) => spec.kind === kind);
}
function collect<K extends Kind>(s: S, kind: K): Entry<K>[] {
  const entries: Entry<K>[] = [];
  const add = (source: Source, specs: readonly StaticModifierSpec[] | undefined) => {
    for (const spec of specs ?? [])
      if (spec.kind === kind) entries.push({ source, spec: spec as Spec<K> });
  };
  for (const seat of content.seats) {
    for (const host of board(s.players[seat])) {
      const d = pokemon(s, host);
      add({ seat, host, id: d.gameplayId }, d.staticModifiers);
      const tools = active.effectiveTools(s, host);
      const hasSource =
        d.abilities.some((a) => hasAbilityModifier(a, kind)) ||
        tools.some((a) => hasAbilityModifier(definition(s, a.card).grant, kind));
      if (hasSource) {
        for (const a of queryEffectiveAbilities(s, host)) {
          add({ seat, host, id: a.id, ability: true }, a.staticModifiers);
        }
      }
      for (const a of tools) {
        const tool = definition(s, a.card);
        add({ seat, host, id: tool.gameplayId }, tool.staticModifiers);
      }
      if (host.attachments.some((a) => a.role === "special_energy") && !active.suppressed(s, host))
        for (const a of host.attachments) {
          if (a.role !== "special_energy") continue;
          const energy = definition(s, a.card);
          add({ seat, host, id: energy.gameplayId }, energy.staticModifiers);
        }
    }
  }
  if (s.stadium) {
    const d = definition(s, s.stadium.card);
    add({ seat: s.stadium.owner, id: d.gameplayId }, d.staticModifiers);
  }
  return entries;
}

function inScope(
  scope: StaticModifierSpec["scope"],
  source: Source,
  seat: content.SeatId,
  target?: E,
) {
  switch (scope) {
    case "self":
      return !!target && source.host?.id === target.id;
    case "own_board":
      return source.seat === seat;
    case "opponent_board":
      return source.seat !== seat;
    case "both_boards":
      return true;
  }
}
function matches(s: S, e: E, pred?: CardPredicate) {
  return pred === undefined || matchesCardPredicate(pokemon(s, e), pred, e);
}
function applicable<K extends Kind>(s: S, e: E, kind: K) {
  const seat = active.ownerOf(s, e);
  return collect(s, kind).filter(
    ({ source, spec }) =>
      inScope(spec.scope, source, seat, e) &&
      (!("activeOnly" in spec) || !spec.activeOnly || s.players[seat].active === e) &&
      (!("target" in spec) || matches(s, e, spec.target)),
  );
}

type NumericKind = "damage_out" | "damage_in" | "max_hp" | "retreat_delta";
function total<T extends Spec<NumericKind>>(
  entries: { source: Source; spec: T }[],
  value: (spec: T) => number,
) {
  const seen = new Set<string>();
  return entries.reduce((sum, { source, spec }) => {
    const key = (source.ability ? "ability:" : "card:") + source.id + ":" + spec.kind;
    if (spec.nonStacking && seen.has(key)) return sum;
    seen.add(key);
    return sum + value(spec);
  }, 0);
}
export function queryStaticDamageOut(s: S, user: E, target: E): number {
  const seat = active.ownerOf(s, user),
    rival = s.players[content.other(seat)].active;
  if (active.ownerOf(s, target) === seat) return 0;
  return total(
    applicable(s, user, "damage_out").filter(
      ({ spec }) =>
        (!spec.opponentActiveOnly || rival === target) &&
        matches(s, user, spec.attacker) &&
        matches(s, target, spec.defender),
    ),
    (spec) => spec.amount,
  );
}
export function queryStaticDamageIn(s: S, user: E, target: E): number {
  const opponent = active.ownerOf(s, user) !== active.ownerOf(s, target);
  const entries = applicable(s, target, "damage_in").filter(
    ({ spec }) =>
      (!spec.opponentAttackOnly || opponent) &&
      matches(s, target, spec.defender) &&
      matches(s, user, spec.attacker),
  );
  return total(entries, (spec) => spec.delta);
}
export function queryStaticMaxHPDelta(s: S, target: E): number {
  return total(
    applicable(s, target, "max_hp"),
    (spec) =>
      spec.delta *
      (spec.perAttachedEnergy === undefined
        ? 1
        : active
            .queryEffectiveEnergyUnits(s, target)
            .filter((u) => u.includes(spec.perAttachedEnergy!)).length),
  );
}
export function queryStaticRetreat(s: S, target: E): { free: boolean; delta: number } {
  return {
    free: applicable(s, target, "retreat_free").length > 0,
    delta: total(applicable(s, target, "retreat_delta"), (spec) => spec.delta),
  };
}
function colorless(s: S, seat: content.SeatId, spec: Spec<"reduce_colorless_cost">) {
  const p = s.players[content.other(seat)];
  if (spec.by === "const") return spec.amount ?? 0;
  const count =
    spec.by === "opponent_taken_prizes"
      ? Math.max(0, s.config.rules.prizeCount - remainingPrizes(p))
      : board(p).filter((host) => matches(s, host, spec.match)).length;
  return count * (spec.amount ?? 1);
}
export function queryStaticAttackCost(
  s: S,
  user: E,
  move: content.AttackSlotDefinition,
): { waived: boolean; colorlessReduction: number } {
  const seat = active.ownerOf(s, user);
  const moveMatches = (spec: { attackId?: string }) =>
    spec.attackId === undefined || spec.attackId === move.id;
  const waived = applicable(s, user, "waive_attack_cost").some(
    ({ spec }) => moveMatches(spec) && s.players[seat].lostZone.length >= (spec.minLostZone ?? 0),
  );
  if (waived) return { waived: true, colorlessReduction: 0 };
  const nonStackingBy = new Set<string>();
  let reduction = 0;
  for (const { spec } of applicable(s, user, "reduce_colorless_cost")) {
    if (!moveMatches(spec)) continue;
    if (spec.nonStacking && nonStackingBy.has(spec.by)) continue;
    if (spec.nonStacking) nonStackingBy.add(spec.by);
    reduction += colorless(s, seat, spec);
  }
  return { waived: false, colorlessReduction: reduction };
}
export function queryStaticWeakness(
  s: S,
  target: E,
): { matched: true; value: { attribute: Energy; factor: number } | null } | { matched: false } {
  const allowed = ({ source, spec }: Entry<"remove_weakness"> | Entry<"override_weakness">) =>
    !source.ability ||
    !spec.blockedByAbilityProtection ||
    !active.protectsFromAbility(s, target, source.seat);
  if (applicable(s, target, "remove_weakness").some(allowed)) return { matched: true, value: null };
  const overrides = applicable(s, target, "override_weakness").filter(allowed);
  const chosen = overrides.find((x) => x.source.seat !== active.ownerOf(s, target)) ?? overrides[0];
  return chosen
    ? { matched: true, value: { attribute: chosen.spec.attribute, factor: chosen.spec.factor } }
    : { matched: false };
}
export function queryStaticBenchLimits(s: S, seat: content.SeatId): number[] {
  return collect(s, "bench_limit")
    .filter(
      ({ source, spec }) =>
        inScope(spec.scope, source, seat) &&
        (!spec.requiresOwnBoardMatch ||
          board(s.players[seat]).some((e) => matches(s, e, spec.requiresOwnBoardMatch))),
    )
    .map(({ spec }) => spec.limit);
}
export function queryStaticConditionImmunity(
  s: S,
  target: E,
  kind: ConditionSpec["kind"],
  existing = false,
): boolean {
  return applicable(s, target, "immune_conditions").some(
    ({ spec }) => (!existing || spec.cureExisting) && spec.conditions.includes(kind),
  );
}
export function queryStaticToolLimits(s: S, target: E): number[] {
  return applicable(s, target, "tool_limit").map(({ spec }) => spec.limit);
}
