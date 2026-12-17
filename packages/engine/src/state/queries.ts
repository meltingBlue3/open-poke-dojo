import { lookup, type SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { InPlayEntityRecord, MatchState, PlayerState } from "./model.js";
export const definition = (s: MatchState, id: CardInstanceId) =>
  lookup(s.config.content, s.instances[id]!.printId);
export const top = (e: InPlayEntityRecord) => e.layers.at(-1)!.card;
export function pokemon(s: MatchState, e: InPlayEntityRecord) {
  const d = definition(s, top(e));
  if (d.category !== "pokemon") throw Error("invalid form");
  return d;
}
export const effectiveMaxHP = (s: MatchState, e: InPlayEntityRecord) => pokemon(s, e).hp;
export const remainingHP = (s: MatchState, e: InPlayEntityRecord) =>
  effectiveMaxHP(s, e) - 10 * e.damageCounters;
export const retreatCost = (s: MatchState, e: InPlayEntityRecord) => pokemon(s, e).retreat;
export const board = (p: PlayerState) => (p.active ? [p.active, ...p.bench] : p.bench);
export function energyUnits(s: MatchState, e: InPlayEntityRecord) {
  return e.attachments.flatMap((a) => {
    const d = definition(s, a.card);
    return d.category === "energy" && a.role === "basic_energy" ? d.provides.map((x) => [x]) : [];
  });
}
export const ref = (s: MatchState, seat: SeatId, i: number) =>
  seat + "-" + s.players[seat].epoch + "-" + i;
export const handRefs = (s: MatchState, seat: SeatId) =>
  s.players[seat].hand.map((_, i) => ref(s, seat, i));
export const basics = (s: MatchState, seat: SeatId) =>
  handRefs(s, seat).filter(
    (_, i) => definition(s, s.players[seat].hand[i]!).category === "pokemon",
  );
