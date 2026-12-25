import {
  other,
  seats,
  type SeatId,
  type AttackSlotDefinition,
  type AbilitySlotDefinition,
} from "../domain/content.js";
import type { EnergyAttributeCode as Energy } from "../domain/identity.js";
import type { ConditionSpec } from "../conditions/index.js";
import { matchesCardPredicate, type CardPredicate } from "../domain/predicate.js";
import type { MatchState as S, InPlayEntityRecord as E } from "../state/model.js";
import { board, definition, pokemon, remainingPrizes } from "../state/board.js";
import {
  effectiveTools,
  ownerOf,
  protectsFromAbility,
  suppressed,
  queryEffectiveEnergyUnits,
} from "./active.js";
import { queryEffectiveAbilities } from "./abilities.js";
import {
  compileLegacyAbilityModifiers,
  compileLegacyToolModifiers,
  compileLegacyStadiumModifiers,
} from "./static-legacy.js";

export {
  compileLegacyAbilityModifiers,
  compileLegacyToolModifiers,
  compileLegacyStadiumModifiers,
} from "./static-legacy.js";

/** Pure query-time declarations. Values never get materialized in MatchState.modifiers. */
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
  | {
      kind: "max_hp";
      delta: number;
      perAttachedEnergy?: Energy;
      scope: "self" | "own_board" | "both_boards";
      target?: CardPredicate;
      nonStacking?: boolean;
    }
  | {
      kind: "retreat_delta";
      delta: number;
      scope: "self" | "own_board" | "both_boards";
      activeOnly?: boolean;
      target?: CardPredicate;
      nonStacking?: boolean;
    }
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
    }
  | {
      kind: "remove_weakness";
      scope: "self" | "own_board" | "both_boards";
      target?: CardPredicate;
      blockedByAbilityProtection?: boolean;
    }
  | {
      kind: "override_weakness";
      scope: "opponent_board" | "both_boards";
      target?: CardPredicate;
      attribute: Energy;
      factor: number;
      blockedByAbilityProtection?: boolean;
    }
  | {
      kind: "bench_limit";
      limit: number;
      scope: "both_boards" | "own_board";
      requiresOwnBoardMatch?: CardPredicate;
    }
  | { kind: "tool_limit"; limit: number; scope: "self" | "own_board"; target?: CardPredicate }
  | {
      kind: "immune_conditions";
      scope: "self" | "own_board" | "both_boards";
      conditions: ConditionSpec["kind"][];
      target?: CardPredicate;
    };

type Kind = StaticModifierSpec["kind"];
type Spec<K extends Kind> = Extract<StaticModifierSpec, { kind: K }>;
type Source = { seat: SeatId; host?: E; id: string; ability?: true; legacy?: true };
type Entry<K extends Kind> = { source: Source; spec: Spec<K> };

function hasAbilityModifier(a: AbilitySlotDefinition, kind: Kind) {
  if (a.staticModifiers?.some((spec) => spec.kind === kind)) return true;
  switch (kind) {
    case "damage_out":
      return !!a.damageAura;
    case "damage_in":
      return !!a.damageReduction;
    case "retreat_free":
      return a.rule === "free_basic_retreat";
    case "waive_attack_cost":
      return !!a.waiveAttackCost;
    case "reduce_colorless_cost":
      return a.reduceColorlessByOpponentPrizes !== undefined || !!a.reduceColorlessByOpponentV;
    case "remove_weakness":
      return a.removeWeaknessForAttribute !== undefined;
    case "override_weakness":
      return !!a.weaknessOverride;
    case "tool_limit":
      return a.mechanic === "expand_tools";
    default:
      return false;
  }
}
function abilitySources(s: S, host: E, kind: Kind) {
  const printed = pokemon(s, host).abilities;
  const grants = effectiveTools(s, host).flatMap((a) => definition(s, a.card).grant ?? []);
  return [...printed, ...grants].some((a) => hasAbilityModifier(a, kind))
    ? queryEffectiveAbilities(s, host)
    : [];
}
function collect<K extends Kind>(s: S, kind: K): Entry<K>[] {
  const entries: Entry<K>[] = [];
  const add = (
    source: Source,
    specs: readonly StaticModifierSpec[] | undefined,
    legacy = false,
  ) => {
    for (const spec of specs ?? [])
      if (spec.kind === kind)
        entries.push({
          source: legacy ? { ...source, legacy: true } : source,
          spec: spec as Spec<K>,
        });
  };
  for (const seat of seats) {
    for (const host of board(s.players[seat])) {
      const d = pokemon(s, host);
      add({ seat, host, id: d.gameplayId }, d.staticModifiers);
      for (const a of abilitySources(s, host, kind)) {
        const source: Source = { seat, host, id: a.id, ability: true };
        add(source, compileLegacyAbilityModifiers(a), true);
        add(source, a.staticModifiers);
      }
      for (const a of effectiveTools(s, host)) {
        const tool = definition(s, a.card),
          source = { seat, host, id: tool.gameplayId };
        add(source, compileLegacyToolModifiers(tool), true);
        add(source, tool.staticModifiers);
      }
      if (!suppressed(s, host))
        for (const a of host.attachments) {
          if (a.role !== "special_energy") continue;
          const energy = definition(s, a.card);
          add({ seat, host, id: energy.gameplayId }, energy.staticModifiers);
        }
    }
  }
  if (s.stadium) {
    const d = definition(s, s.stadium.card),
      source = { seat: s.stadium.owner, id: d.gameplayId };
    add(source, compileLegacyStadiumModifiers(d), true);
    add(source, d.staticModifiers);
  }
  return entries;
}

function inScope(scope: StaticModifierSpec["scope"], source: Source, seat: SeatId, target?: E) {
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
  const seat = ownerOf(s, e);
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
    // Ability IDs and card gameplay IDs are separate namespaces. Mark even stackable matches,
    // preserving the legacy aura order when one copy is marked nonStacking.
    const key =
      (source.ability ? "ability:" : "card:") +
      source.id +
      ":" +
      spec.kind +
      (source.legacy ? ":legacy" : ":authored");
    if (spec.nonStacking && seen.has(key)) return sum;
    seen.add(key);
    return sum + value(spec);
  }, 0);
}
export function queryStaticDamageOut(s: S, user: E, target: E): number {
  const seat = ownerOf(s, user),
    rival = s.players[other(seat)].active;
  if (ownerOf(s, target) === seat) return 0;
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
  const opponent = ownerOf(s, user) !== ownerOf(s, target);
  const entries = applicable(s, target, "damage_in").filter(
    ({ spec }) =>
      (!spec.opponentAttackOnly || opponent) &&
      matches(s, target, spec.defender) &&
      matches(s, user, spec.attacker),
  );
  // Legacy selfOnly is evaluated first, and its ability ID never participates in aura deduplication.
  const self = entries.filter((e) => e.source.legacy && !e.spec.opponentAttackOnly);
  const rest = entries.filter((e) => !self.includes(e));
  return self.reduce((sum, e) => sum + e.spec.delta, 0) + total(rest, (spec) => spec.delta);
}
export function queryStaticMaxHPDelta(s: S, target: E): number {
  return total(
    applicable(s, target, "max_hp"),
    (spec) =>
      spec.delta *
      (spec.perAttachedEnergy === undefined
        ? 1
        : queryEffectiveEnergyUnits(s, target).filter((u) => u.includes(spec.perAttachedEnergy!))
            .length),
  );
}
export function queryStaticRetreat(s: S, target: E): { free: boolean; delta: number } {
  return {
    free: applicable(s, target, "retreat_free").length > 0,
    delta: total(applicable(s, target, "retreat_delta"), (spec) => spec.delta),
  };
}
function colorless(s: S, seat: SeatId, spec: Spec<"reduce_colorless_cost">) {
  const p = s.players[other(seat)];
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
  move: AttackSlotDefinition,
): { waived: boolean; colorlessReduction: number } {
  const seat = ownerOf(s, user);
  const moveMatches = (spec: { attackId?: string }) =>
    spec.attackId === undefined || spec.attackId === move.id;
  const waived = applicable(s, user, "waive_attack_cost").some(
    ({ spec }) => moveMatches(spec) && s.players[seat].lostZone.length >= (spec.minLostZone ?? 0),
  );
  if (waived) return { waived: true, colorlessReduction: 0 };
  const legacyKinds = new Set<string>();
  let reduction = 0;
  for (const { spec, source } of applicable(s, user, "reduce_colorless_cost")) {
    if (!moveMatches(spec)) continue;
    // Both old fields were existential (.some), so multiple legacy slots did not stack.
    if (source.legacy && legacyKinds.has(spec.by)) continue;
    if (source.legacy) legacyKinds.add(spec.by);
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
    !protectsFromAbility(s, target, source.seat);
  if (applicable(s, target, "remove_weakness").some(allowed)) return { matched: true, value: null };
  const overrides = applicable(s, target, "override_weakness").filter(allowed);
  const chosen = overrides.find((x) => x.source.seat !== ownerOf(s, target)) ?? overrides[0];
  return chosen
    ? { matched: true, value: { attribute: chosen.spec.attribute, factor: chosen.spec.factor } }
    : { matched: false };
}
export function queryStaticBenchLimits(s: S, seat: SeatId): number[] {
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
): boolean {
  return applicable(s, target, "immune_conditions").some(({ spec }) =>
    spec.conditions.includes(kind),
  );
}
export function queryStaticToolLimits(s: S, target: E): number[] {
  return applicable(s, target, "tool_limit").map(({ spec }) => spec.limit);
}
