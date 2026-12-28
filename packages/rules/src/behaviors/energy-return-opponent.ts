import {
  board,
  other,
  type CardScript,
  type ScriptParams,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { parameters } from "./parameters.js";

function opposingHosts(s: ScriptState, actor: SeatId, params?: ScriptParams) {
  const rival = s.players[other(actor)];
  return params?.scope === "active" ? board(rival).filter((h) => h === rival.active) : board(rival);
}

const returnOpponentEnergy: CardScript = {
  id: "std.return-opponent-energy",
  validateParams: parameters({
    scope: (v) => v === "active" || v === "board",
    secondOpening: (v) => v === undefined || v === true,
  }),
  canExecuteEffect(s, seat, _card, params) {
    return (
      (!params?.secondOpening || (seat !== s.first && s.players[seat].personalTurns === 1)) &&
      opposingHosts(s, seat, params).some((h) =>
        h.attachments.some((a) => a.role.endsWith("energy")),
      )
    );
  },
  effectPrompt({ s, seat, prompt }, params) {
    return prompt.selectAttachments({
      seat: other(seat),
      reason: "return_attachment",
      filter: (a, host) =>
        opposingHosts(s, seat, params).includes(host) && a.role.endsWith("energy"),
    });
  },
  effectExecute({ seat, answer, ops, result }) {
    if (answer?.kind !== "attachments") return ops.flow.complete(result(0));
    ops.flow.complete(
      result(ops.board.detach({ seat: other(seat), id: answer.host }, answer.cards[0]!, "hand")),
    );
  },
};

export const opponentEnergyReturnScripts: readonly CardScript[] = [returnOpponentEnergy];
