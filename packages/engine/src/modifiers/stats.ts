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
import type { MatchState as S, InPlayEntityRecord as E } from "../state/model.js";
export const queryEffectiveMaxHP = (s: S, e: E) =>
  pokemon(s, e).hp + delta(s, e, "max_hp") + queryStaticMaxHPDelta(s, e);
export const remainingHP = (s: S, e: E) => queryEffectiveMaxHP(s, e) - 10 * e.damageCounters;
export function queryEffectiveRetreat(s: S, e: E) {
  const { free, delta: staticDelta } = queryStaticRetreat(s, e);
  return free ? 0 : Math.max(0, pokemon(s, e).retreat + delta(s, e, "retreat_delta") + staticDelta);
}
/** Current Active's bench arrival follows the latest turn start, not evolution's activation. */
export function movedToActiveThisTurn(s: S, e: E) {
  const seat = ownerOf(s, e);
  if (s.players[seat].active !== e || !s.turn) return false;
  const start = s.events.findLastIndex((event) => event.type === "window" && event.window === "T0");
  return (
    start >= 0 &&
    s.events
      .slice(start + 1)
      .some(
        (event) =>
          (event.type === "retreat" || event.type === "switched" || event.type === "promote") &&
          event.seat === seat,
      )
  );
}
export function queryEffectiveAttackCost(s: S, e: E, move: AttackSlotDefinition) {
  const { waived, colorlessReduction } = queryStaticAttackCost(s, e, move);
  if (waived) return [];
  const opponent = other(ownerOf(s, e)),
    alternate = move.altCostIfOpponentTrait;
  const cost =
    alternate &&
    board(s.players[opponent]).some((host) => pokemon(s, host).ruleTags?.includes(alternate.trait))
      ? alternate.cost
      : move.alternateCost?.when === "moved_to_active_this_turn" && movedToActiveThisTurn(s, e)
        ? move.alternateCost.cost
        : move.cost;
  let reduction = colorlessReduction;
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
  const x = queryStaticWeakness(s, target);
  return x.matched ? x.value : pokemon(s, target).weakness;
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
