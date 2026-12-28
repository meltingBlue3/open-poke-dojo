import {
  board,
  pokemon,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function futureHosts(s: ScriptState, seat: SeatId) {
  return board(s.players[seat]).filter((h) => pokemon(s, h).ruleTags?.includes("future"));
}

function energyPool(s: ScriptState, seat: SeatId) {
  return s.players[seat].discard.filter((c) => basicType(s, c) !== undefined);
}

function required(s: ScriptState, seat: SeatId) {
  return Math.min(futureHosts(s, seat).length, energyPool(s, seat).length);
}

export const distributeFutureEnergy: CardScript = {
  id: "std.attach-one-each-future",
  canExecuteEffect: (s, seat) => required(s, seat) > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (!data) {
      const count = required(s, seat);
      if (!count) return null;
      return prompt.selectCards({
        seat,
        zone: "discard",
        reason: "attach_energy",
        min: count,
        max: count,
        filter: (c) => basicType(s, c) !== undefined,
      });
    }
    const hosts = futureHosts(s, seat);
    const used = Array.isArray(data.used) ? data.used : [];
    return prompt.selectEntities({
      seat,
      reason: "attach_energy",
      filter: (h) => hosts.includes(h) && !used.includes(h.id),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    if (answer?.kind === "cards" && answer.cards.length) {
      return ops.flow.setStepState({ cards: answer.cards, used: [] });
    }
    if (answer?.kind !== "entity") return ops.flow.complete(result(0));
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const cards = Array.isArray(data?.cards) ? data.cards : [];
    const used = Array.isArray(data?.used) ? [...data.used, answer.entity] : [];
    if (used.length < cards.length) return ops.flow.setStepState({ cards, used });
    let count = 0;
    for (const [i, card] of cards.entries()) {
      const host = futureHosts(s, seat).find((h) => h.id === used[i]);
      const energy = energyPool(s, seat).find((c) => c === card);
      if (!host || !energy) throw Error("invalid attachment distribution");
      count += ops.board.attach({ seat, id: host.id }, energy, "discard");
    }
    ops.flow.complete(result(count));
  },
  effectValidateStepState(s, frame, data) {
    const { cards, used } = data,
      seat = frame.controller;
    if (Object.keys(data).length !== 2 || !Array.isArray(cards) || !Array.isArray(used))
      return false;
    const pool = energyPool(s, seat),
      hosts = futureHosts(s, seat);
    return (
      cards.length > 0 &&
      cards.length === required(s, seat) &&
      new Set(cards).size === cards.length &&
      cards.every((id) => pool.includes(id)) &&
      used.length < cards.length &&
      new Set(used).size === used.length &&
      used.every((id) => hosts.some((h) => h.id === id))
    );
  },
};
