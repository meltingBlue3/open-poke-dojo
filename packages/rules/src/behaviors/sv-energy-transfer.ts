import {
  board,
  other,
  Unresolved,
  type AttachmentRecord,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";

const energy = (a: AttachmentRecord) => a.role === "basic_energy" || a.role === "special_energy";

/** The attacker chooses both ends. The original owner keeps the whole Energy card. */
function opposingTransfer(id: string, activeOnly: boolean): CardScript {
  function origin(s: ScriptState, seat: SeatId, data: Record<string, unknown>) {
    const p = s.players[other(seat)];
    if (!p.bench.length || Object.keys(data).length !== 2) return;
    const from = board(p).find((h) => h.id === data.from && (!activeOnly || h === p.active));
    const a = from?.attachments.find((a) => a.card === data.card && energy(a));
    if (from && a) return { from, card: a.card };
  }
  return {
    id,
    effectValidateStepState: (s, frame, data) => !!origin(s, frame.controller, data),
    effectPrompt({ s, seat, frame, prompt }) {
      const rival = other(seat),
        p = s.players[rival];
      const step = frame.stepState;
      if (step?.kind === "behavior") {
        const source = origin(s, seat, step.data);
        if (!source) throw new Unresolved("invalid transfer source");
        return prompt.selectEntities({
          seat: rival,
          reason: "energy_move_target",
          filter: (e) => e.id !== source.from.id,
        });
      }
      if (!p.active || !p.bench.length) return null;
      return prompt.selectAttachments({
        seat: rival,
        reason: "move_energy",
        ...(activeOnly ? { host: p.active.id } : {}),
        filter: energy,
      });
    },
    effectExecute({ s, seat, frame, ops, answer, result }) {
      if (answer?.kind === "attachments")
        return ops.flow.setStepState({ from: answer.host, card: answer.cards[0]! });
      const step = frame.stepState;
      if (step?.kind !== "behavior" || answer?.kind !== "entity")
        return ops.flow.complete(result(0));
      const source = origin(s, seat, step.data);
      if (!source) throw new Unresolved("invalid transfer source");
      const rival = other(seat),
        from = source.from.id;
      const ok = ops.board.transfer(
        { seat: rival, id: from },
        { seat: rival, id: answer.entity },
        source.card,
      );
      ops.flow.complete(
        result(Number(ok), {
          blocked: !ok,
          selectedCards: [source.card],
          selectedTargets: [from, answer.entity],
        }),
      );
    },
  };
}
export const opposingEnergyScripts: readonly CardScript[] = [
  opposingTransfer("std.transfer-opponent-active", true),
  opposingTransfer("std.transfer-opponent-board", false),
];
