import { other, remainingPrizes, type CardScript } from "@open-poke-dojo/engine";

export const waveThreePassiveScripts: readonly CardScript[] = [
  {
    id: "w3.briar-gate",
    canExecuteEffect: (s, seat) => remainingPrizes(s.players[other(seat)]) === 2,
    effectExecute({ ops, result }) {
      ops.modifiers.add({
        side: "self",
        modifier: {
          kind: "attack_damage_prize",
          scope: "seat",
          duration: "until_end_of_own_turn",
          value: 1,
          filter: { requireTrait: "tera", opponentActiveOnly: true },
        },
      });
      ops.flow.complete(result(1));
    },
  },
];
