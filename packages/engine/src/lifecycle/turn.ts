import { checkpoint } from "../checkpoints/knockout.js";
import { other, type SeatId } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
export function beginTurn(m: Mutation, a: SeatId) {
  m.turn(a);
  m.window("T1");
  if (!m.s.players[a].deck.length) return m.end({ winner: other(a), reason: "deck_out" });
  m.draw(a, "T1", 1);
  m.main();
}
export function endTurn(m: Mutation) {
  m.endCause();
  m.window("Z");
  m.discardExpiringTools();
  const delayed = m.endTurnKnockouts();
  m.expire();
  if (delayed) return checkpoint(m);
  checkupAfterEndTurn(m);
}
export function checkupAfterEndTurn(m: Mutation) {
  m.window("C");
  if (m.checkup()) return;
  checkpoint(m);
}
