import {
  board,
  canAttachEnergy,
  definition,
  lostOnLastOpponentTurn,
  type CardScript,
  type ScriptState,
  type SeatId,
  type ScriptParams,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";
import { attribute, parameters } from "./parameters.js";

const basicDiscard = (s: ScriptState, seat: SeatId, p?: ScriptParams) =>
  s.players[seat].discard.filter((c) => basicType(s, c) === p?.attribute);

const attachAfterKnockout: CardScript = {
  id: "std.attach-discard-type-after-knockout",
  tactic: "attach_energy",
  validateParams: parameters({ attribute }),
  canExecuteEffect: (s, seat, _, p) =>
    lostOnLastOpponentTurn(s, seat) && basicDiscard(s, seat, p).length > 0,
  effectPrompt({ s, seat, frame, prompt }, p) {
    const pool = basicDiscard(s, seat, p);
    if (frame.stepState?.kind !== "behavior") {
      if (!pool.length) return null;
      return prompt.selectCards({
        seat,
        zone: "discard",
        reason: "basic_energy",
        min: 1,
        max: 1,
        filter: (c) => pool.includes(c),
      });
    }
    const card = pool.find(
      (c) => frame.stepState?.kind === "behavior" && c === frame.stepState.data.card,
    )!;
    return prompt.selectEntities({
      seat,
      reason: "attach_energy",
      filter: (h) => canAttachEnergy(s, h, definition(s, card), "discard"),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }, p) {
    if (answer?.kind === "cards") return ops.flow.setStepState({ card: answer.cards[0] });
    if (answer?.kind !== "entity" || frame.stepState?.kind !== "behavior")
      return ops.flow.complete(result(0));
    const card = basicDiscard(s, seat, p).find(
      (c) => frame.stepState?.kind === "behavior" && c === frame.stepState.data.card,
    );
    if (!card) throw Error("missing basic Energy attachment");
    ops.flow.complete(result(ops.board.attach({ seat, id: answer.entity }, card, "discard")));
  },
  effectValidateStepState(s, f, d, p) {
    return (
      Object.keys(d).length === 1 &&
      lostOnLastOpponentTurn(s, f.controller) &&
      basicDiscard(s, f.controller, p).some(
        (c) =>
          c === d.card &&
          board(s.players[f.controller]).some((h) =>
            canAttachEnergy(s, h, definition(s, c), "discard"),
          ),
      )
    );
  },
};

export const knockoutAttachScripts: readonly CardScript[] = [attachAfterKnockout];
