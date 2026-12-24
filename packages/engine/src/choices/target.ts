import type { SeatId } from "../domain/content.js";
import type { MatchState, PlayerPrompt } from "../state/model.js";
import { board } from "../state/queries.js";
export function targetPrompt(
  s: MatchState,
  seat: SeatId,
  generation: number,
  targetSeat: SeatId,
  reason: string,
  damagedOnly = false,
): PlayerPrompt {
  return {
    seat,
    generation,
    kind: "select_target",
    max: 1,
    reason,
    targetSeat,
    options: board(s.players[targetSeat]).flatMap((e, i) =>
      damagedOnly && !e.damageCounters ? [] : [seat + "-" + generation + "-" + i],
    ),
  };
}
