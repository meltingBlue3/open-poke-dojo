import type { BorrowedSlot } from "../behaviors/types.js";
import { matchEnergy } from "../energy/matcher.js";
import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import { other, type AttackSlotDefinition, type SeatId } from "../domain/content.js";
import { board, pokemon } from "../state/board.js";
import { ownerOf, values, delta, sum, queryEffectiveEnergyUnits } from "./active.js";
import {
  queryStaticMaxHPDelta,
  queryStaticRetreat,
  queryStaticAttackCost,
  queryStaticWeakness,
  queryStaticBenchLimits,
  queryStaticToolLimits,
} from "./static.js";
import type { Position as S, InPlayEntityRecord as E } from "../state/model.js";
export const queryEffectiveMaxHP = (s: S, e: E) =>
  pokemon(s, e).hp +
  delta(s, e, "max_hp") +
  queryStaticMaxHPDelta(s, e) +
  collectActiveScripts(s, "onQueryMaxHp").reduce(
    (n, { source, script }) => n + script.onQueryMaxHp!(readView({ ...source, target: e })),
    0,
  );
export const remainingHP = (s: S, e: E) => queryEffectiveMaxHP(s, e) - 10 * e.damageCounters;
export function queryEffectiveRetreat(s: S, e: E) {
  const { free, delta: staticDelta } = queryStaticRetreat(s, e);
  const change = collectActiveScripts(s, "onQueryRetreatCost").reduce(
    (n, { source, script }) => n + script.onQueryRetreatCost!(readView({ ...source, target: e })),
    0,
  );
  return free
    ? 0
    : Math.max(0, pokemon(s, e).retreat + delta(s, e, "retreat_delta") + staticDelta + change);
}
/** Current Active's bench arrival follows the latest turn start, not evolution's activation. */
export function movedToActiveThisTurn(s: S, e: E) {
  return s.players[ownerOf(s, e)].active === e && e.movedToActiveTurn === s.turn;
}
function baseAttackCost(s: S, e: E, move: AttackSlotDefinition) {
  const opponent = other(ownerOf(s, e)),
    alternate = move.alternateCost;
  return alternate?.when === "opponent_trait" &&
    board(s.players[opponent]).some((host) => pokemon(s, host).ruleTags?.includes(alternate.trait))
    ? alternate.cost
    : move.alternateCost?.when === "moved_to_active_this_turn" && movedToActiveThisTurn(s, e)
      ? move.alternateCost.cost
      : move.cost;
}
export function queryEffectiveAttackCost(
  s: S,
  e: E,
  move: AttackSlotDefinition & { borrowed?: BorrowedSlot },
  extra: AttackSlotDefinition["cost"] = [],
) {
  const binding = move.borrowed;
  if (binding) move = { ...move, id: binding.slot };
  const { waived, colorlessReduction } = queryStaticAttackCost(s, e, move);
  if (waived) return [];
  const cost = baseAttackCost(s, e, move);
  const change = sum(values(s, ownerOf(s, e), "attack_cost_delta", e, move.id));
  let reduction = colorlessReduction + Math.max(0, -change),
    free = 0;
  let units = cost.filter((unit) => {
    if (unit !== 11 || !reduction) return true;
    reduction--;
    return false;
  });
  for (const { source, script } of collectActiveScripts(
    s,
    "onQueryAttackCost",
    move,
    binding?.source,
  )) {
    const next = script.onQueryAttackCost!(readView({ ...source, user: e, move, cost: units }));
    if (Array.isArray(next)) units = [...next];
    else if (next) {
      if (!Number.isSafeInteger(next.reduceAny) || next.reduceAny < 0)
        throw Error("invalid cost reduction");
      free += next.reduceAny;
    }
  }
  for (let i = 0; i < change; i++) units.push(11);
  if (!free) return units;
  if (free >= units.length) return [];
  const paid = queryEffectiveEnergyUnits(s, e);
  // Bonus costs cannot be waived. Match them first against real units.
  const indices = matchEnergy([...extra, ...units], paid, free, extra.length)?.slice(extra.length);
  if (!indices) return units.slice(free);
  const keep = indices.flatMap((x, i) => (x >= 0 ? [units[i]!] : []));
  return keep.slice(0, Math.max(0, units.length - free));
}
export const queryAttackRestrictions = (s: S, e: E) => ({
  cannotAttack: !!delta(s, e, "cannot_attack"),
  cannotRetreat: !!delta(s, e, "cannot_retreat"),
});
export function queryEffectiveWeakness(s: S, target: E) {
  if (values(s, ownerOf(s, target), "remove_weakness", target).length) return null;
  const x = queryStaticWeakness(s, target);
  let value = x.matched ? x.value : pokemon(s, target).weakness;
  for (const { source, script } of collectActiveScripts(s, "onQueryWeakness")) {
    const change = script.onQueryWeakness!(readView({ ...source, target }));
    if (change !== undefined) value = change;
  }
  return value;
}
export function queryEffectiveBenchLimit(s: S, seat: SeatId) {
  const limits = [...values(s, seat, "bench_limit"), ...queryStaticBenchLimits(s, seat)];
  return limits.length ? Math.min(...limits) : 5;
}
export function queryEffectiveToolLimit(s: S, e: E) {
  const limits = [...values(s, ownerOf(s, e), "tool_limit", e), ...queryStaticToolLimits(s, e)];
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
