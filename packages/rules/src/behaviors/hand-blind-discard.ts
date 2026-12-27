import { other, type CardScript } from "@open-poke-dojo/engine";

// Only face-down indices are exposed; the engine shuffles the correspondence before discard.
export const blindHandScripts: readonly CardScript[] = [
  {
    id: "std.blind-discard-hand",
    effectPrompt({ s, seat, prompt }) {
      return prompt.choose({
        reason: "blind_hand",
        values: Array.from({ length: s.players[other(seat)].hand.length }, (_, i) => i),
      });
    },
    effectExecute({ answer, ops, result }) {
      ops.flow.complete(
        result(answer?.kind === "option" ? ops.zones.discardBlindHandCard(answer.option) : 0),
      );
    },
  },
];
