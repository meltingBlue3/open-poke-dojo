// Leaf queries shared by the modifier modules; no derived-stat dependencies here.
import { lookup, type SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { MatchState, InPlayEntityRecord, PlayerState } from "./model.js";
export const definition = (s: MatchState, id: CardInstanceId) =>
  lookup(s.config.content, s.instances[id]!.printId);
export const top = (e: InPlayEntityRecord) => e.layers.at(-1)!.card;
export function pokemon(s: MatchState, e: InPlayEntityRecord) {
  const d = definition(s, top(e));
  if (d.asPokemon) return d.asPokemon;
  if (d.category !== "pokemon") throw Error("invalid form");
  return d;
}
export const remainingPrizes = (p: PlayerState) => p.prizes.filter((slot) => slot.card).length;
export const board = (p: PlayerState) => (p.active ? [p.active, ...p.bench] : p.bench);
export const ref = (s: MatchState, seat: SeatId, i: number) =>
  seat + "-" + s.players[seat].epoch + "-" + i;
