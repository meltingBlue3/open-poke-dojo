import { other, seats } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import { remainingHP } from "../state/queries.js";
import { beginTurn, endTurn } from "../lifecycle/turn.js";
import { victory } from "./victory.js";
export function checkpoint(m: Mutation) {
  m.window("K");
  for (const seat of seats) {
    const e = m.s.players[seat].active;
    if (e && remainingHP(m.s, e) <= 0) m.knockout(seat);
    const bench = m.s.players[seat].bench;
    for (let i = bench.length - 1; i >= 0; i--)
      if (remainingHP(m.s, bench[i]!) <= 0) m.knockout(seat, i);
  }
  m.capPrizes();
  settle(m);
}
export function settle(m: Mutation) {
  const s = m.s,
    { A, B } = s.players;
  const taker = s.pendingPrizes[0];
  if (taker) return m.ask("prize", [taker.seat]);
  for (const a of [other(s.current), s.current]) {
    const p = s.players[a];
    if (!p.active && p.bench.length) return m.ask("promote", [a]);
  }
  const facts = {
    P: A.prizes.every((x) => !x.card),
    Q: B.prizes.every((x) => !x.card),
    X: !A.active,
    Y: !B.active,
  };
  m.victory(facts);
  const winner = victory(facts);
  if (winner === "continue" && s.checkpointOrigin === "effect") return m.main();
  if (winner === "continue")
    return s.checkpointOrigin === "checkup" ? beginTurn(m, other(s.current)) : endTurn(m);
  m.end({ winner, reason: "ordinary" });
}
