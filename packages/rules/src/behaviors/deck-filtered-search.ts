import { Energy, queryEffectiveBenchLimit, type CardScript } from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

// Ordinary deck searches lack a manual-Ability declaration check for a full bench.
const benchRoom: CardScript = {
  id: "std.require-deck-and-bench-room",
  canExecuteEffect: (s, seat) =>
    s.players[seat].deck.length > 0 &&
    s.players[seat].bench.length < queryEffectiveBenchLimit(s, seat),
  effectExecute({ ops, result }) {
    ops.flow.complete(result(0));
  },
};

const water: CardScript = {
  id: "std.search-basic-water",
  canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "deck",
      min: 0,
      max: 2,
      reason: "search_deck",
      revealAllToActor: true,
      confirmEmpty: true,
      filter: (card) => basicType(s, card) === Energy.Water,
    }),
  effectExecute({ seat, ops, answer, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    const count = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" });
    ops.flow.shuffle(seat, "deck");
    ops.flow.complete(result(count));
  },
};

export const filteredSearchScripts: readonly CardScript[] = [benchRoom, water];
