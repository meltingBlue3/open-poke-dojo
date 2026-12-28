import { type CardScript, type ResolutionFrame, type ScriptState } from "@open-poke-dojo/engine";

// Record the actual outgoing Active and incoming Bench in the completed engine step.
export const switchTransferSourceEnergy: CardScript = {
  id: "std.switch-transfer-source-energy",
  canExecuteEffect: (s, seat) => !!s.players[seat].active && s.players[seat].bench.length > 0,
  effectPrompt({ seat, prompt }) {
    return prompt.selectEntities({ seat, zone: "bench", reason: "switch" });
  },
  effectExecute({ s, seat, ops, answer, result }) {
    const old = s.players[seat].active;
    if (!old || answer?.kind !== "entity") return ops.flow.complete(result(0));
    if (!ops.board.switchActive({ seat, id: answer.entity }, "active"))
      return ops.flow.complete(result(0, { blocked: true }));
    ops.flow.complete(result(1, { selectedTargets: [old.id, answer.entity] }));
  },
};

function switchedPair(s: ScriptState, frame: Readonly<ResolutionFrame>) {
  const previous = frame.nodes[frame.stepIndex - 1];
  const fact = frame.locals[frame.stepIndex - 1];
  if (
    previous?.kind !== "behavior" ||
    previous.id !== switchTransferSourceEnergy.id ||
    fact?.actualCount !== 1 ||
    fact.blocked ||
    fact.selectedTargets?.length !== 2
  )
    return;
  const p = s.players[frame.controller];
  const [from, to] = fact.selectedTargets;
  const bench = p.bench.find((h) => h.id === from);
  if (!bench || !p.active || p.active.id !== to) return;
  return { from: bench, to: p.active };
}

export const transferSwitchedSourceEnergy: CardScript = {
  id: "std.transfer-switched-source-energy",
  effectPrompt({ s, seat, frame, prompt }) {
    const pair = switchedPair(s, frame);
    if (!pair) return null;
    return prompt.selectAttachments({
      seat,
      host: pair.from.id,
      reason: "transfer_energy",
      min: 0,
      max: pair.from.attachments.filter((a) => a.role.endsWith("energy")).length,
      filter: (a) => a.role.endsWith("energy"),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const pair = switchedPair(s, frame);
    if (!pair || answer?.kind !== "attachments") return ops.flow.complete(result(0));
    let count = 0;
    for (const card of answer.cards) {
      if (ops.board.transfer({ seat, id: pair.from.id }, { seat, id: pair.to.id }, card)) count++;
    }
    ops.flow.complete(result(count));
  },
};
