import {
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  queryEffectiveEnergyUnits,
} from "../modifiers/index.js";
import { isBasic, type SeatId, type RuleTag } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { InPlayEntityRecord, MatchState } from "./model.js";
import { board, pokemon, definition, ref } from "./board.js";
export { board, pokemon, definition, top, remainingPrizes, ref } from "./board.js";
/** A Pokémon ability source can be its top layer or an attached card granting the effect. */
export function isSourceHost(host: InPlayEntityRecord, source: CardInstanceId | undefined) {
  return (
    source !== undefined &&
    (host.layers.at(-1)?.card === source || host.attachments.some((a) => a.card === source))
  );
}
export function evolvesFrom(s: MatchState, host: InPlayEntityRecord, card: CardInstanceId) {
  const form = definition(s, card);
  return form.category === "pokemon" && !form.basic && form.evolvesFrom === pokemon(s, host).name;
}
export const effectiveMaxHP = (s: MatchState, e: InPlayEntityRecord) => queryEffectiveMaxHP(s, e);
export { remainingHP } from "../modifiers/stats.js";
export const retreatCost = (s: MatchState, e: InPlayEntityRecord) => queryEffectiveRetreat(s, e);
export const boardTraitCount = (s: MatchState, seat: SeatId, trait: RuleTag) =>
  board(s.players[seat]).filter((e) => pokemon(s, e).ruleTags?.includes(trait)).length;
export const energyUnits = (s: MatchState, e: InPlayEntityRecord) =>
  queryEffectiveEnergyUnits(s, e);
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
