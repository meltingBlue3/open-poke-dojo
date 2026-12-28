import {
  type CardInstanceId,
  type CardScript,
  type ScriptParams,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import {
  activeEnergyPool,
  chosenCards,
  reachableExact,
  sumUnits,
} from "./energy-unit-selection.js";
import { integer, parameters } from "./parameters.js";

function candidates(s: ScriptState, seat: SeatId, params?: ScriptParams) {
  const pool = activeEnergyPool(s, seat);
  return { pool, required: Math.min(Number(params?.amount), sumUnits(pool)) };
}

// Select whole Energy cards until their effective units meet the printed amount.
// A multi-unit card may cover a remainder, but redundant cards are never moved.
export const unitRouting: CardScript = {
  id: "std.route-source-energy-units",
  validateParams: parameters({ amount: integer(1, 60) }),
  effectPrompt({ s, seat, frame, prompt }, params) {
    const p = s.players[seat],
      { pool, required } = candidates(s, seat, params);
    if (!p.active || !p.bench.length || !required) return null;
    const cards = chosenCards(frame);
    if (sumUnits(pool.filter((a) => cards.includes(a.card))) >= required)
      return prompt.selectEntities({ seat, zone: "bench", reason: "energy_move_target" });
    return prompt.selectAttachments({
      seat,
      host: p.active.id,
      reason: "move_energy",
      filter: (a) =>
        pool.some((x) => x.card === a.card) &&
        !cards.includes(a.card) &&
        reachableExact(pool, [...cards, a.card], required),
    });
  },
  effectValidateStepState(s, frame, data, params) {
    const { pool, required } = candidates(s, frame.controller, params);
    const cards = data.cards;
    return (
      Object.keys(data).length === 1 &&
      Array.isArray(cards) &&
      cards.length > 0 &&
      s.players[frame.controller].bench.length > 0 &&
      new Set(cards).size === cards.length &&
      cards.every((c) => pool.some((a) => a.card === c)) &&
      reachableExact(pool, cards as CardInstanceId[], required)
    );
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const cards = chosenCards(frame);
    if (answer?.kind === "attachments")
      return ops.flow.setStepState({ cards: [...cards, ...answer.cards] });
    const src = s.players[seat].active;
    let count = 0;
    if (src && answer?.kind === "entity")
      for (const card of cards)
        if (ops.board.transfer({ seat, id: src.id }, { seat, id: answer.entity }, card)) count++;
    ops.flow.complete(result(count));
  },
};
