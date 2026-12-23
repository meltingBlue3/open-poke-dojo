import {
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  queryEffectiveEnergyUnits,
} from "../modifiers/index.js";
import { isBasic, lookup, type SeatId, type RuleTag } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { InPlayEntityRecord, MatchState, PlayerState } from "./model.js";
export const definition = (s: MatchState, id: CardInstanceId) =>
  lookup(s.config.content, s.instances[id]!.printId);
export const top = (e: InPlayEntityRecord) => e.layers.at(-1)!.card;
export function pokemon(s: MatchState, e: InPlayEntityRecord) {
  const d = definition(s, top(e));
  if (d.asPokemon) return d.asPokemon;
  if (d.category !== "pokemon") throw Error("invalid form");
  return d;
}
export function evolvesFrom(s: MatchState, host: InPlayEntityRecord, card: CardInstanceId) {
  const form = definition(s, card);
  return form.category === "pokemon" && !form.basic && form.evolvesFrom === pokemon(s, host).name;
}
export const effectiveMaxHP = (s: MatchState, e: InPlayEntityRecord) => queryEffectiveMaxHP(s, e);
export const remainingHP = (s: MatchState, e: InPlayEntityRecord) =>
  effectiveMaxHP(s, e) - 10 * e.damageCounters;
export const retreatCost = (s: MatchState, e: InPlayEntityRecord) => queryEffectiveRetreat(s, e);
export const remainingPrizes = (p: PlayerState) => p.prizes.filter((slot) => slot.card).length;
export const board = (p: PlayerState) => (p.active ? [p.active, ...p.bench] : p.bench);
export const boardTraitCount = (s: MatchState, seat: SeatId, trait: RuleTag) =>
  board(s.players[seat]).filter((e) => pokemon(s, e).ruleTags?.includes(trait)).length;
export const energyUnits = (s: MatchState, e: InPlayEntityRecord) =>
  queryEffectiveEnergyUnits(s, e);
export const ref = (s: MatchState, seat: SeatId, i: number) =>
  seat + "-" + s.players[seat].epoch + "-" + i;
export const handRefs = (s: MatchState, seat: SeatId) =>
  s.players[seat].hand.map((_, i) => ref(s, seat, i));
export const basics = (s: MatchState, seat: SeatId, bench = false, ordinary = false) =>
  handRefs(s, seat).filter((_, i) => {
    const d = definition(s, s.players[seat].hand[i]!);
    if (d.setup === "ban") return false;
    if (d.setup === "active") return !ordinary && !bench;
    if (d.setup === "second") return !ordinary && seat !== s.first;
    return isBasic(d) || (!ordinary && d.setup === "optional");
  });
