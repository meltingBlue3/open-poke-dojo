import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import { other, type AttackSlotDefinition, type SeatId } from "../domain/content.js";
import { board, pokemon } from "../state/board.js";
import { ownerOf, values, delta } from "./active.js";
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
export function queryEffectiveAttackCost(s: S, e: E, move: AttackSlotDefinition) {
  const { waived, colorlessReduction } = queryStaticAttackCost(s, e, move);
  if (waived) return [];
  const opponent = other(ownerOf(s, e)),
    alternate = move.alternateCost;
  const cost =
    alternate?.when === "opponent_trait" &&
    board(s.players[opponent]).some((host) => pokemon(s, host).ruleTags?.includes(alternate.trait))
      ? alternate.cost
      : move.alternateCost?.when === "moved_to_active_this_turn" && movedToActiveThisTurn(s, e)
        ? move.alternateCost.cost
        : move.cost;
  let reduction = colorlessReduction;
  let units = cost.filter((unit) => {
    if (unit !== 11 || !reduction) return true;
    reduction--;
    return false;
  });
  for (const { source, script } of collectActiveScripts(s, "onQueryAttackCost", move)) {
    const next = script.onQueryAttackCost!(readView({ ...source, user: e, move, cost: units }));
    if (next) units = [...next];
  }
  return units;
}
export const queryAttackRestrictions = (s: S, e: E) => ({
  cannotAttack: !!delta(s, e, "cannot_attack"),
  cannotRetreat: !!delta(s, e, "cannot_retreat"),
});
export function queryEffectiveWeakness(s: S, target: E) {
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
