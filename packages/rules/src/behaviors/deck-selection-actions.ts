import {
  type CardInstanceId,
  type CardScript,
  type ScriptState,
  type SeatId,
  type ResolutionFrame,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function selected(frame: Readonly<ResolutionFrame>): CardInstanceId[] {
  const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
  return Array.isArray(data?.cards) ? data.cards : [];
}

function unused(s: ScriptState, selectedCards: readonly CardInstanceId[], card: CardInstanceId) {
  const type = basicType(s, card);
  return type !== undefined && selectedCards.every((c) => basicType(s, c) !== type);
}

const distinctEnergy: CardScript = {
  id: "std.search-distinct-basic-energies",
  canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const cards = selected(frame);
    return prompt.selectCards({
      seat,
      zone: "deck",
      reason: "search_deck",
      min: 0,
      max: 1,
      revealAllToActor: true,
      confirmEmpty: true,
      filter: (c) => unused(s, cards, c),
    });
  },
  effectExecute({ seat, frame, ops, answer, result }) {
    const cards = selected(frame);
    if (answer?.kind === "cards" && answer.cards.length)
      return ops.flow.setStepState({ cards: [...cards, ...answer.cards] });
    const count = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" });
    ops.flow.shuffle(seat);
    ops.flow.complete(result(count));
  },
  effectValidateStepState(s, f, d) {
    const cards = d.cards;
    if (Object.keys(d).length !== 1 || !Array.isArray(cards) || !cards.length) return false;
    const deck = s.players[f.controller].deck;
    return cards.every((id, i) => deck.includes(id) && unused(s, cards.slice(0, i), id));
  },
};

const discardAny: CardScript = {
  id: "std.search-discard-any",
  canExecuteEffect: (s: ScriptState, seat: SeatId) => s.players[seat].deck.length > 0,
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "deck",
      reason: "search_deck",
      min: 0,
      max: 5,
      revealAllToActor: true,
      confirmEmpty: true,
    }),
  effectExecute({ seat, ops, answer, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    const count = ops.zones.move({ seat, from: "deck", to: "discard", cards, reveal: "public" });
    ops.flow.shuffle(seat);
    ops.flow.complete(result(count));
  },
};

export const deckSelectionActionScripts: readonly CardScript[] = [distinctEnergy, discardAny];
