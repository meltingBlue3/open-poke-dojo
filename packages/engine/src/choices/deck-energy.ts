import type { SeatId } from "../domain/content.js";
import { matchesEnergyHost } from "../domain/predicate.js";
import type { EffectNode } from "../resolution/frame.js";
import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import { board, pokemon } from "../state/queries.js";

type DeckEnergy = Extract<EffectNode, { kind: "attach_deck_energy" }>;

export function matchesDeckEnergyHost(
  s: MatchState,
  seat: SeatId,
  n: DeckEnergy,
  host: InPlayEntityRecord,
) {
  return (
    (n.hostZone !== "bench" || s.players[seat].bench.includes(host)) &&
    matchesEnergyHost(pokemon(s, host), n)
  );
}

export function deckEnergyAvailable(s: MatchState, seat: SeatId, n: DeckEnergy) {
  const p = s.players[seat];
  // Looking at hidden cards and shuffling them is itself legal, even without a match.
  if (n.remainderDestination === "deck_shuffle") return p.deck.length > 0;
  if (n.revealTop) return p.deck.length > 0 && (n.hostZone !== "bench" || p.bench.length > 0);
  return board(p).some((host) => matchesDeckEnergyHost(s, seat, n, host));
}
