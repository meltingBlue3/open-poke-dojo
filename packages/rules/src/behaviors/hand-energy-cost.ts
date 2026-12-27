import { Energy, other, type CardScript } from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

// The hand fee must be a basic Grass Energy, not a special Energy that
// happens to provide Grass. The subsequent public target/counter nodes are DSL.
const discardBasicGrassForBenchCounters: CardScript = {
  id: "std.discard-basic-grass-for-bench-counters",
  canExecuteEffect(s, seat) {
    return (
      s.players[other(seat)].bench.length > 0 &&
      s.players[seat].hand.some((card) => basicType(s, card) === Energy.Grass)
    );
  },
  effectPrompt({ s, seat, prompt }) {
    return prompt.selectCards({
      seat,
      zone: "hand",
      reason: "discard_energy",
      min: 1,
      max: 1,
      filter: (card) => basicType(s, card) === Energy.Grass,
    });
  },
  effectExecute({ seat, answer, ops, result }) {
    if (answer?.kind !== "cards" || answer.cards.length !== 1)
      throw Error("missing basic Grass Energy cost");
    const paid = ops.zones.move({
      seat,
      from: "hand",
      to: "discard",
      cards: answer.cards,
      cost: true,
      reveal: "public",
    });
    if (paid !== 1) throw Error("basic Grass Energy cost was not paid");
    ops.flow.complete(result(paid, { paidCards: answer.cards }));
  },
};

export const handEnergyCostScripts: readonly CardScript[] = [discardBasicGrassForBenchCounters];
