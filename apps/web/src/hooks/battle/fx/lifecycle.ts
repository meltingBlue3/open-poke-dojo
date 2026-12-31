import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { Flight } from "./motion";
import { relative, type Slot } from "./transition";

type View = BattleViewEnvelope["view"];

export function closingLabel(view: View) {
  if (!view.result) return null;
  if (view.result.reason === "deck_out") return "牌库已空";
  const players = Object.values(view.players);
  if (players.some((p) => p.prizes.length && !p.prizes.some(Boolean))) return "奖赏卡已取完";
  if (view.result.reason === "ordinary" && players.some((p) => !p.active && p.bench.length === 0)) {
    return "场上已无宝可梦";
  }
  return null;
}

// Only the live transition from setup calls this. Never consult covered cards.
export function openingFlights(view: View, seat: SeatId) {
  const flights: Flight[] = [];
  if (view.turn !== 1 || view.result) return flights;
  for (const side of ["A", "B"] as const) {
    const owner = relative(side, seat);
    const { active, bench } = view.players[side];
    [active, ...bench].forEach((entity, slot) => {
      if (!entity || "faceDown" in entity) return;
      const at: Slot = `${owner}:${slot}`;
      flights.push({ kind: "opening", from: at, to: at, owner, print: entity.print });
    });
  }
  return flights;
}
