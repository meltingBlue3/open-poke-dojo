import { board, other, type CardScript } from "@open-poke-dojo/engine";
import { integer, parameters } from "./parameters.js";
export const discardOpponentTop: CardScript = {
  id: "rules.discard-opponent-top",
  validateParams: parameters({ count: integer(1, 60) }),
  effectExecute({ s, seat, ops, result }, p) {
    const rival = other(seat);
    const cards = s.players[rival].deck.slice(0, Number(p?.count));
    ops.flow.complete(result(ops.zones.move({ seat: rival, from: "deck", to: "discard", cards })));
  },
};
export const healAll: CardScript = {
  id: "rules.heal-all-boards",
  validateParams: parameters({ amount: (n) => integer(10, 990)(n) && Number(n) % 10 === 0 }),
  canExecuteEffect(s, seat) {
    return [seat, other(seat)].some((id) => board(s.players[id]).some((e) => e.damageCounters > 0));
  },
  effectExecute({ s, seat, ops, result }, p) {
    let count = 0;
    for (const side of [seat, other(seat)])
      for (const host of board(s.players[side]))
        count += ops.board.heal({ seat: side, id: host.id }, Number(p?.amount));
    ops.flow.complete(result(count));
  },
};
// RefCodec requires a real first host for attachment answers. Offer zero before the
// nonempty selection so passing never decodes a fictitious host or reveals a choice.
export const discardBoard: CardScript = {
  id: "rules.discard-own-board-basic-energy",
  effectPrompt({ s, seat, frame, prompt }) {
    const total = board(s.players[seat]).reduce(
      (n, h) => n + h.attachments.filter((a) => a.role === "basic_energy").length,
      0,
    );
    if (!total) return null;
    if (frame.stepState?.kind !== "behavior")
      return prompt.choose({ reason: "discard_attached_energy", values: [0, 1] });
    return prompt.selectAttachments({
      seat,
      min: 1,
      max: total,
      reason: "discard_attached_energy",
      filter: (a) => a.role === "basic_energy",
    });
  },
  effectExecute({ s, seat, ops, result, answer }) {
    if (answer?.kind === "option" && answer.option === 1)
      return ops.flow.setStepState({ stage: "select" });
    let count = 0;
    if (answer?.kind === "attachments")
      for (const card of answer.cards) {
        const host = board(s.players[seat]).find((h) =>
          h.attachments.some((a) => a.card === card && a.role === "basic_energy"),
        );
        if (!host) throw Error("missing basic energy host");
        count += ops.board.detach({ seat, id: host.id }, card, "discard");
      }
    ops.flow.complete(result(count));
  },
  effectValidateStepState(s, frame, data) {
    return (
      data.stage === "select" &&
      Object.keys(data).length === 1 &&
      board(s.players[frame.controller]).some((h) =>
        h.attachments.some((a) => a.role === "basic_energy"),
      )
    );
  },
};
