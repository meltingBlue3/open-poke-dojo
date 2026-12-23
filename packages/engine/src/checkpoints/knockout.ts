import { other, seats } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import type { InPlayEntityRecord } from "../state/model.js";
import { remainingHP } from "../state/queries.js";
import { beginTurn, checkupAfterEndTurn, endTurn } from "../lifecycle/turn.js";
import { moves } from "../modifiers/rules.js";
import { victory } from "./victory.js";
export function checkpoint(m: Mutation) {
  m.window("K");
  if (m.capacity()) return;
  if (m.s.checkpointOrigin === "attack" && m.survive()) return;
  const knockedOut = (e: InPlayEntityRecord) => e.pendingKnockout || remainingHP(m.s, e) <= 0;
  for (const seat of seats) {
    const e = m.s.players[seat].active;
    if (e && knockedOut(e)) m.knockout(seat);
    const bench = m.s.players[seat].bench;
    for (let i = bench.length - 1; i >= 0; i--) if (knockedOut(bench[i]!)) m.knockout(seat, i);
  }
  m.capPrizes();
  settle(m);
}
export function settle(m: Mutation) {
  const s = m.s,
    { A, B } = s.players;
  if (m.capacity()) return;
  const taker = s.pendingPrizes[0];
  if (taker) return m.ask("prize", [taker.seat]);
  const next = s.extraTurnQueue[0] ?? other(s.current);
  for (const a of [next, other(next)]) {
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
  if (winner === "continue" && s.checkpointOrigin === "end_turn") return checkupAfterEndTurn(m);
  if (winner === "continue" && s.progress.endTurn) return endTurn(m);
  if (winner === "continue" && s.checkpointOrigin === "effect") return m.main();
  if (winner === "continue" && s.checkpointOrigin === "attack") {
    const second = moves(s, true);
    if (second.length) return m.request({ kind: "second", moves: second });
  }
  if (winner === "continue")
    return s.checkpointOrigin === "checkup" ? beginTurn(m, m.nextTurn()) : endTurn(m);
  m.end({ winner, reason: "ordinary" });
}
