import type { EngineTx } from "../effects/operations.js";
import { attachmentOps, combatOps, flowOps, prizeOps, zonesOps } from "../effects/operations.js";
import { hostResponses } from "../damage/responses.js";
import { runFrames } from "../effects/interpreter.js";
import { moves } from "../modifiers/rules.js";
import {
  prepareKnockouts,
  collectKnockouts,
  hasKnockouts,
  settleBoard,
} from "../checkpoints/knockout.js";
import { other, type SeatId } from "../domain/content.js";
export function beginTurn(tx: EngineTx, a: SeatId) {
  flowOps.turn(tx, a);
  flowOps.setWindow(tx, "T1");
  if (!tx.s.players[a].deck.length)
    return prizeOps.end(tx, { winner: other(a), reason: "deck_out" });
  zonesOps.draw(tx, a, "T1", 1);
  flowOps.main(tx);
}
function awaitingResponses(tx: EngineTx, seat?: SeatId) {
  const plan = hostResponses(tx.s, seat);
  if (!plan) return false;
  flowOps.pushFrame(tx, plan.nodes, plan.cards, plan.to, undefined, undefined, plan.controller);
  return !runFrames(tx);
}
export function endTurn(tx: EngineTx) {
  flowOps.endCause(tx);
  flowOps.setWindow(tx, "Z");
  attachmentOps.discardExpiringTools(tx);
  if (!awaitingResponses(tx)) finishEndTurn(tx, tx.s.current);
}
export function finishEndTurn(tx: EngineTx, completed: SeatId) {
  if (completed === tx.s.current && awaitingResponses(tx, other(completed))) return;
  combatOps.markDelayedKnockout(tx);
  flowOps.expire(tx);
  // Losing a temporary HP bonus can be lethal on either board, even without a delayed effect.
  if (hasKnockouts(tx.s)) return checkpoint(tx);
  checkupAfterEndTurn(tx);
}
function checkupAfterEndTurn(tx: EngineTx) {
  flowOps.setWindow(tx, "C");
  if (flowOps.checkup(tx)) return;
  checkpoint(tx);
}

export function checkpoint(tx: EngineTx) {
  if (prepareKnockouts(tx) && !awaitingResponses(tx)) finishKnockouts(tx);
}
export function finishKnockouts(tx: EngineTx) {
  collectKnockouts(tx);
  settle(tx);
}

function readyForReactions(s: EngineTx["s"]) {
  return (
    !s.pendingPrizes.length &&
    [s.players.A, s.players.B].every((p) => p.active && p.prizes.some((slot) => slot.card))
  );
}

export function settle(tx: EngineTx, resumed?: "promotion") {
  const s = tx.s;
  // Once prizes and promotions are settled, a deferred reaction can own the checkpoint.
  if (readyForReactions(s)) {
    const reaction = flowOps.drainMoved(tx);
    if (reaction) {
      if (reaction === "mutation" || runFrames(tx)) checkpoint(tx);
      return;
    }
  }
  if (settleBoard(tx, resumed) !== "continue") return;
  if (s.checkpointOrigin === "end_turn") return checkupAfterEndTurn(tx);
  if (s.progress.endTurn) return endTurn(tx);
  if (s.checkpointOrigin === "effect") return flowOps.main(tx);
  if (s.checkpointOrigin === "attack") {
    const second = moves(s, true);
    if (second.length) return flowOps.request(tx, { kind: "second", moves: second });
  }
  return s.checkpointOrigin === "checkup" ? beginTurn(tx, flowOps.nextTurn(tx)) : endTurn(tx);
}
