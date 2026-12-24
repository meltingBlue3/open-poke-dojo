import { other, seats, type AttackSlotDefinition, type SeatId } from "../domain/content.js";
import { board, pokemon, definition, remainingPrizes } from "../state/board.js";
import { ownerOf, effectiveTools, protectsFromAbility, values, delta, stadium } from "./active.js";
import { queryEffectiveAbilities } from "./abilities.js";
import type { MatchState as S, InPlayEntityRecord as E } from "../state/model.js";
export const queryEffectiveMaxHP = (s: S, e: E) => pokemon(s, e).hp + delta(s, e, "max_hp");
export function queryEffectiveRetreat(s: S, e: E) {
  const d = pokemon(s, e);
  if (
    d.basic &&
    board(s.players[ownerOf(s, e)]).some((host) =>
      queryEffectiveAbilities(s, host).some((a) => a.rule === "free_basic_retreat"),
    )
  )
    return 0;
  const reduction = effectiveTools(s, e).reduce(
    (total, a) => total + (definition(s, a.card).retreatReduction ?? 0),
    0,
  );
  return Math.max(0, d.retreat + delta(s, e, "retreat_delta") - reduction);
}
export function queryEffectiveAttackCost(s: S, e: E, move: AttackSlotDefinition) {
  const abilities = queryEffectiveAbilities(s, e);
  if (
    abilities.some(
      (a) =>
        a.waiveAttackCost &&
        s.players[ownerOf(s, e)].lostZone.length >= a.waiveAttackCost.minLostZone,
    )
  )
    return [];
  const opponent = other(ownerOf(s, e));
  const alternate = move.altCostIfOpponentTrait;
  const cost =
    alternate &&
    board(s.players[opponent]).some((host) => pokemon(s, host).ruleTags?.includes(alternate.trait))
      ? alternate.cost
      : move.cost;
  let reduction = abilities.some((a) => a.reduceColorlessByOpponentPrizes === move.id)
    ? Math.max(0, s.config.rules.prizeCount - remainingPrizes(s.players[opponent]))
    : 0;
  if (abilities.some((a) => a.reduceColorlessByOpponentV))
    reduction += board(s.players[opponent]).filter((host) =>
      pokemon(s, host).ruleTags?.some((tag) => ["V", "VMAX", "VSTAR", "V-UNION"].includes(tag)),
    ).length;
  return cost.filter((unit) => {
    if (unit !== 11 || !reduction) return true;
    reduction--;
    return false;
  });
}
export const queryAttackRestrictions = (s: S, e: E) => ({
  cannotAttack: !!delta(s, e, "cannot_attack"),
  cannotRetreat: !!delta(s, e, "cannot_retreat"),
});
export function queryEffectiveWeakness(s: S, target: E) {
  const d = pokemon(s, target);
  if (
    seats.some((seat) =>
      board(s.players[seat]).some((source) =>
        queryEffectiveAbilities(s, source).some(
          (a) =>
            a.removeWeaknessForAttribute === d.attribute && !protectsFromAbility(s, target, seat),
        ),
      ),
    )
  )
    return null;
  if (protectsFromAbility(s, target, other(ownerOf(s, target)))) return d.weakness;
  for (const source of board(s.players[other(ownerOf(s, target))])) {
    for (const { weaknessOverride } of queryEffectiveAbilities(s, source)) {
      if (weaknessOverride?.targetAttribute === d.attribute)
        return { attribute: weaknessOverride.attribute, factor: weaknessOverride.factor };
    }
  }
  return d.weakness;
}
export function queryEffectiveBenchLimit(s: S, seat: SeatId) {
  const limits = values(s, seat, "bench_limit");
  if (stadium(s) === "shrink") limits.push(4);
  if (
    stadium(s) === "expand" &&
    board(s.players[seat]).some((e) => pokemon(s, e).ruleTags?.includes("tera"))
  )
    limits.push(8);
  return limits.length ? Math.min(...limits) : 5;
}
export function queryEffectiveToolLimit(s: S, e: E) {
  const limits = values(s, ownerOf(s, e), "tool_limit", e);
  if (queryEffectiveAbilities(s, e).some((a) => a.mechanic === "expand_tools")) limits.push(4);
  return limits.length ? Math.min(...limits) : 1;
}
export function overflows(s: S) {
  const tasks: S["pendingOverflows"] = [],
    first = s.overflowFirst ?? s.stadium?.owner ?? s.current;
  for (const seat of [first, other(first)]) {
    const p = s.players[seat],
      excess = p.bench.length - queryEffectiveBenchLimit(s, seat);
    if (excess > 0) tasks.push({ seat, excess, options: p.bench.map((_, i) => i) });
    for (const e of board(p)) {
      const options = e.attachments.flatMap((a, i) => (a.role === "pokemon_tool" ? [i] : []));
      const excess = options.length - queryEffectiveToolLimit(s, e);
      if (excess > 0) tasks.push({ seat, host: e.id, excess, options });
    }
  }
  return tasks;
}
