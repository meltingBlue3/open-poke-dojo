import { type EngineTx, boardOps, combatOps, flowOps, prizeOps } from "../effects/operations.js";
import { other, seats } from "../domain/content.js";
import type { InPlayEntityRecord, Position } from "../state/model.js";
import { board, remainingHP } from "../state/queries.js";
import { victory } from "./victory.js";

function knockedOut(s: Position, e: InPlayEntityRecord) {
  return e.pendingKnockout || remainingHP(s, e) <= 0;
}

export function hasKnockouts(s: Position) {
  return seats.some((seat) => board(s.players[seat]).some((e) => knockedOut(s, e)));
}

export function prepareKnockouts(tx: EngineTx) {
  flowOps.setWindow(tx, "K");
  if (boardOps.capacity(tx)) return false;
  return tx.s.checkpointOrigin !== "attack" || !flowOps.survive(tx);
}
export function collectKnockouts(tx: EngineTx) {
  for (const seat of seats) {
    const e = tx.s.players[seat].active;
    if (e && knockedOut(tx.s, e)) combatOps.knockout(tx, seat);
    const bench = tx.s.players[seat].bench;
    for (let i = bench.length - 1; i >= 0; i--)
      if (knockedOut(tx.s, bench[i]!)) combatOps.knockout(tx, seat, i);
  }
  prizeOps.capPrizes(tx);
}

export function settleBoard(tx: EngineTx, resumed?: "promotion"): "continue" | void {
  const s = tx.s,
    { A, B } = s.players;
  if (boardOps.capacity(tx)) return;
  const taker = s.pendingPrizes[0];
  if (taker) return flowOps.ask(tx, "prize", [taker.seat]);
  const P = A.prizes.every((x) => !x.card);
  const Q = B.prizes.every((x) => !x.card);
  // Keep both choices of a double KO. A bench still counts as a surviving board
  // even when a one-sided prize win makes selecting the replacement immaterial.
  const decided =
    s.config.rules.skipDecidedPromotion && !resumed && P !== Q && (P ? A.active : B.active);
  const next = s.extraTurnQueue[0] ?? other(s.current);
  for (const a of [next, other(next)]) {
    const p = s.players[a];
    if (!decided && !p.active && p.bench.length) return flowOps.ask(tx, "promote", [a]);
  }
  const facts = { P, Q, X: !board(A).length, Y: !board(B).length };
  prizeOps.victory(tx, facts);
  const winner = victory(facts);
  if (winner === "continue") return winner;
  prizeOps.end(tx, { winner, reason: "ordinary" });
}
