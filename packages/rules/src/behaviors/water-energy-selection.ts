import { Energy, type CardScript } from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";
import { makeDiscardRecoveryScript } from "./combinators.js";

const waterDiscard: CardScript = {
  id: "std.discard-up-to-two-basic-water",
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "hand",
      reason: "discard_hand_energy",
      min: 0,
      max: 2,
      filter: (card) => basicType(s, card) === Energy.Water,
      showCandidates: true,
    }),
  effectExecute({ seat, ops, answer, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    const n = cards.length ? ops.zones.move({ seat, from: "hand", to: "discard", cards }) : 0;
    ops.flow.complete(result(n));
  },
};

export const waterEnergySelectionScripts: readonly CardScript[] = [
  waterDiscard,
  makeDiscardRecoveryScript(
    "std.recover-three-basic-water",
    (d) => d.category === "energy" && d.basic === true && d.provides?.[0] === Energy.Water,
    3,
    "hand",
  ),
];
