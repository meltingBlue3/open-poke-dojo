import {
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  queryEffectiveEnergyUnits,
} from "../modifiers/index.js";
import { isBasic, type SeatId, type RuleTag } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { InPlayEntityRecord, Position, Action } from "./model.js";
import { board, pokemon, definition, ref } from "./board.js";
export { board, pokemon, definition, top, remainingPrizes, ref } from "./board.js";
/** A Pokémon ability source can be its top layer or an attached card granting the effect. */
export function isSourceHost(host: InPlayEntityRecord, source: CardInstanceId | undefined) {
  return (
    source !== undefined &&
    (host.layers.at(-1)?.card === source || host.attachments.some((a) => a.card === source))
  );
}
export function evolvesFrom(s: Position, host: InPlayEntityRecord, card: CardInstanceId) {
  const form = definition(s, card);
  return form.category === "pokemon" && !form.basic && form.evolvesFrom === pokemon(s, host).name;
}
export const effectiveMaxHP = (s: Position, e: InPlayEntityRecord) => queryEffectiveMaxHP(s, e);
export { remainingHP } from "../modifiers/stats.js";
export const retreatCost = (s: Position, e: InPlayEntityRecord) => queryEffectiveRetreat(s, e);
export const boardTraitCount = (s: Position, seat: SeatId, trait: RuleTag) =>
  board(s.players[seat]).filter((e) => pokemon(s, e).ruleTags?.includes(trait)).length;
export const energyUnits = (s: Position, e: InPlayEntityRecord) => queryEffectiveEnergyUnits(s, e);
export const handRefs = (s: Position, seat: SeatId) =>
  s.players[seat].hand.map((_, i) => ref(s, seat, i));
export function attemptedTrainer(s: Position, a: Action) {
  const ref =
    a.kind === "trainer"
      ? a.cards[0]
      : a.kind === "evolve"
        ? a.candy
        : "card" in a
          ? a.card
          : undefined;
  return ref ? s.players[s.current].hand[handRefs(s, s.current).indexOf(ref)] : undefined;
}
export const basics = (s: Position, seat: SeatId, bench = false, ordinary = false) =>
  handRefs(s, seat).filter((_, i) => {
    const d = definition(s, s.players[seat].hand[i]!);
    if (d.setup === "ban") return false;
    if (d.setup === "active") return !ordinary && !bench;
    if (d.setup === "second") return !ordinary && seat !== s.first;
    return isBasic(d) || (!ordinary && d.setup === "optional");
  });
