import { type EngineTx, boardOps, flowOps, zonesOps } from "../effects/operations.js";
import { seats, other, type SeatId } from "../domain/content.js";
import type { Decision } from "../state/model.js";
import { basics } from "../state/queries.js";
import { beginTurn } from "./turn.js";
function reveal(tx: EngineTx) {
  flowOps.setWindow(tx, "S6");
  beginTurn(tx, tx.s.first!);
}
function opening(tx: EngineTx) {
  flowOps.setWindow(tx, "S1");
  for (const seat of seats) zonesOps.deal(tx, seat, "initial");
  return resumeOpening(tx);
}
// Bound automatic work per proposal, without imposing a mulligan limit.
export function resumeOpening(tx: EngineTx) {
  const missing = seats.filter((a) => !tx.s.players[a].active);
  for (let n = 0; ; n++) {
    flowOps.setWindow(tx, "S2");
    const keep = missing.filter((a) => basics(tx.s, a).length);
    if (keep.length) {
      flowOps.setWindow(tx, "S4");
      flowOps.ask(tx, "placement", keep);
      return;
    }
    if (n === 16) return flowOps.pauseOpening(tx);
    if (missing.length === 1) {
      flowOps.setWindow(tx, "S3");
      zonesOps.deal(tx, missing[0]!, "single");
    } else for (const a of missing) zonesOps.deal(tx, a, "mutual");
  }
}
export function setup(
  tx: EngineTx,
  seat: SeatId,
  d: Decision,
  answers: Partial<Record<SeatId, Decision>>,
) {
  const s = tx.s;
  switch (d.kind) {
    case "order":
      flowOps.order(tx, d.choice === "first" ? seat : other(seat));
      return opening(tx);
    case "placement": {
      const declined = seats.filter((a) => {
        const x = answers[a];
        return x?.kind === "placement" && !x.active;
      });
      for (const a of seats) {
        const answer = answers[a];
        if (answer?.kind === "placement" && answer.active)
          boardOps.place(tx, a, answer.bench, answer.active);
      }
      if (declined.length) {
        const missing = seats.filter((a) => !s.players[a].active);
        for (const a of missing) zonesOps.deal(tx, a, missing.length === 2 ? "mutual" : "single");
      }
      if (seats.some((a) => !s.players[a].active)) return resumeOpening(tx);
      flowOps.setWindow(tx, "S5");
      const keeper = seats.find((a) => s.players[a].mulliganBonusMax);
      if (keeper) return flowOps.ask(tx, "bonus", [keeper]);
      return reveal(tx);
    }
    case "bonus":
      zonesOps.draw(tx, seat, "bonus", d.count);
      if (s.players[seat].bench.length < 5) return flowOps.ask(tx, "supplement", [seat]);
      return reveal(tx);
    case "supplement":
      boardOps.place(tx, seat, d.bench);
      return reveal(tx);
  }
}
