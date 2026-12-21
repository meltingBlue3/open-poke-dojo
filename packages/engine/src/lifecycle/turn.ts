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
  m.expire();
  m.window("C");
  if (m.checkup()) return;
  checkpoint(m);
}
