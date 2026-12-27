import type { CardScript } from "@open-poke-dojo/engine";

export const deckTopSelectionScripts: readonly CardScript[] = [
  {
    id: "std.choose-discard-top",
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
    effectPrompt({ s, seat, prompt, frame }) {
      const top = s.players[seat].deck[0];
      if (!top) return null;
      if (frame.stepState?.kind === "behavior")
        return prompt.choose({ reason: "discard_top_count", values: [0, 1] });
      return prompt.selectCards({
        seat,
        zone: "deck",
        reason: "inspect_top",
        min: 0,
        max: 0,
        filter: (c) => c === top,
        confirmEmpty: true,
      });
    },
    effectExecute({ s, seat, frame, answer, ops, result }) {
      const top = s.players[seat].deck[0];
      if (!top) return ops.flow.complete(result(0));
      if (frame.stepState?.kind !== "behavior") {
        ops.zones.inspect(seat, "deck", 1);
        return ops.flow.setStepState({ inspected: true });
      }
      const count =
        answer?.kind === "option" && answer.option === 1
          ? ops.zones.move({ seat, from: "deck", to: "discard", cards: [top] })
          : 0;
      ops.flow.complete(result(count));
    },
    effectValidateStepState(s, f, data) {
      return (
        s.players[f.controller].deck.length > 0 &&
        Object.keys(data).length === 1 &&
        data.inspected === true
      );
    },
  },
];
