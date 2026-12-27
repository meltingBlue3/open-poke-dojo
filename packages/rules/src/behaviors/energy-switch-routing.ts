import {
  board,
  isSourceHost,
  type CardScript,
  type ScriptState,
  type SeatId,
  type CardInstanceId,
} from "@open-poke-dojo/engine";

function activeSource(s: ScriptState, seat: SeatId, card: CardInstanceId | undefined) {
  const active = s.players[seat].active;
  return active && isSourceHost(active, card) ? active : undefined;
}
function count(s: ScriptState, seat: SeatId) {
  return s.players[seat].bench.reduce(
    (n, h) => n + h.attachments.filter((a) => a.role.endsWith("energy")).length,
    0,
  );
}

const switchAndMove: CardScript = {
  id: "std.switch-source-transfer-energy",
  effectPrompt({ s, seat, frame, prompt }) {
    const state = frame.stepState;
    if (state?.kind !== "behavior") return null;
    if (state.data.stage === "optional")
      return prompt.choose({ reason: "transfer_energy", values: [0, 1] });
    return prompt.selectAttachments({
      seat,
      reason: "transfer_energy",
      min: 1,
      max: count(s, seat),
      filter: (a, h) => h !== s.players[seat].active && a.role.endsWith("energy"),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const p = s.players[seat];
    if (!frame.stepState) {
      const source = p.bench.find((h) => isSourceHost(h, frame.sourceCards[0]));
      if (!source || !ops.board.switchActive({ seat, id: source.id }, "active") || !count(s, seat))
        return ops.flow.complete(result(0));
      return ops.flow.setStepState({ stage: "optional" });
    }
    if (answer?.kind === "option" && answer.option === 1)
      return ops.flow.setStepState({ stage: "transfer" });
    if (answer?.kind !== "attachments") return ops.flow.complete(result(0));
    const active = activeSource(s, seat, frame.sourceCards[0]);
    if (!active) throw Error("missing source after switch");
    let moved = 0;
    for (const card of answer.cards) {
      const from = board(p).find((h) => h.attachments.some((a) => a.card === card));
      if (!from) throw Error("missing transfer source");
      if (ops.board.transfer({ seat, id: from.id }, { seat, id: active.id }, card)) moved++;
    }
    ops.flow.complete(result(moved));
  },
  effectValidateStepState(s, frame, data) {
    return (
      Object.keys(data).length === 1 &&
      (data.stage === "optional" || data.stage === "transfer") &&
      !!activeSource(s, frame.controller, frame.sourceCards[0]) &&
      count(s, frame.controller) > 0
    );
  },
};

export const switchRoutingScripts: readonly CardScript[] = [switchAndMove];
