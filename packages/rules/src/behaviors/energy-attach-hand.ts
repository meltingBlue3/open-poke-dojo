import {
  board,
  canAttachEnergy,
  definition,
  Energy,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function waters(s: ScriptState, seat: SeatId) {
  return s.players[seat].hand.filter(
    (c) =>
      basicType(s, c) === Energy.Water &&
      board(s.players[seat]).some((h) => canAttachEnergy(s, h, definition(s, c), "hand")),
  );
}

export const attachWaterFromHand: CardScript = {
  id: "std.attach-hand-water",
  tactic: "attach_energy",
  canExecuteEffect: (s, seat) => waters(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const choices = waters(s, seat);
    const state = frame.stepState;
    if (state?.kind !== "behavior")
      return prompt.selectCards({
        seat,
        zone: "hand",
        reason: "basic_energy",
        min: 1,
        max: 1,
        filter: (c) => choices.includes(c),
      });
    const card = choices.find((c) => c === state.data.card)!;
    return prompt.selectEntities({
      seat,
      reason: "attach",
      filter: (h) => canAttachEnergy(s, h, definition(s, card), "hand"),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    if (answer?.kind === "cards") return ops.flow.setStepState({ card: answer.cards[0] });
    const state = frame.stepState;
    if (answer?.kind !== "entity" || state?.kind !== "behavior")
      throw Error("missing attachment choice");
    const card = waters(s, seat).find((c) => c === state.data.card)!;
    ops.flow.complete(result(ops.board.attach({ seat, id: answer.entity }, card, "hand")));
  },
  effectValidateStepState: (s, f, data) =>
    Object.keys(data).length === 1 && waters(s, f.controller).some((c) => c === data.card),
};
