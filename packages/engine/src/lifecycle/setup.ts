import { seats, other, type SeatId } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import type { Decision } from "../state/model.js";
import { basics } from "../state/queries.js";
import { beginTurn } from "./turn.js";
function reveal(m: Mutation) {
  m.window("S6");
  beginTurn(m, m.s.first!);
}
function opening(m: Mutation) {
  m.window("S1");
  for (const seat of seats) m.deal(seat, "initial");
  return resumeOpening(m);
}
// Bound automatic work per proposal, without imposing a mulligan limit.
export function resumeOpening(m: Mutation) {
  const missing = seats.filter((a) => !m.s.players[a].active);
  for (let n = 0; ; n++) {
    m.window("S2");
    const keep = missing.filter((a) => basics(m.s, a).length);
    if (keep.length) {
      m.window("S4");
      m.ask("placement", keep);
      return;
    }
    if (n === 16) return m.pauseOpening();
    if (missing.length === 1) {
      m.window("S3");
      m.deal(missing[0]!, "single");
    } else for (const a of missing) m.deal(a, "mutual");
  }
}
export function setup(
  m: Mutation,
  seat: SeatId,
  d: Decision,
  answers: Partial<Record<SeatId, Decision>>,
) {
  const s = m.s;
  switch (d.kind) {
    case "order":
      m.order(d.choice === "first" ? seat : other(seat));
      return opening(m);
    case "placement": {
      const declined = seats.filter((a) => {
        const x = answers[a];
        return x?.kind === "placement" && !x.active;
      });
      for (const a of seats) {
        const answer = answers[a];
        if (answer?.kind === "placement" && answer.active) m.place(a, answer.bench, answer.active);
      }
      if (declined.length) {
        const missing = seats.filter((a) => !s.players[a].active);
        for (const a of missing) m.deal(a, missing.length === 2 ? "mutual" : "single");
      }
      if (seats.some((a) => !s.players[a].active)) return resumeOpening(m);
      m.window("S5");
      const keeper = seats.find((a) => s.players[a].mulliganBonusMax);
      if (keeper) return m.ask("bonus", [keeper]);
      return reveal(m);
    }
    case "bonus":
      m.draw(seat, "bonus", d.count);
      if (s.players[seat].bench.length < 5) return m.ask("supplement", [seat]);
      return reveal(m);
    case "supplement":
      m.place(seat, d.bench);
      return reveal(m);
  }
}
