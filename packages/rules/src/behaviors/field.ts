import {
  attachmentUnits,
  board,
  Energy,
  other,
  type ScriptState,
  type CardScript,
  type InPlayEntityRecord,
  type ResolutionFrame,
  type AttachmentRecord,
} from "@open-poke-dojo/engine";

function psychic(s: ScriptState, host: InPlayEntityRecord) {
  return (attachment: AttachmentRecord) =>
    attachmentUnits(s, host, attachment).some((unit) => unit.includes(Energy.Psychic));
}
function hasPsychic(s: ScriptState, host: InPlayEntityRecord) {
  return host.attachments.some(psychic(s, host));
}
function storedHost(
  s: ScriptState,
  frame: Readonly<ResolutionFrame>,
  data: Record<string, unknown>,
) {
  return board(s.players[frame.controller]).find((host) => host.id === data.hostId);
}
export const healDiscardPsychicEnergy: CardScript = {
  id: "rules.heal-discard-psychic-energy",
  canExecuteEffect(s, seat) {
    return board(s.players[seat]).some((host) => hasPsychic(s, host));
  },
  effectPrompt({ s, seat, prompt, frame }) {
    const state = frame.stepState;
    if (state?.kind !== "behavior")
      return prompt.selectEntities({
        seat,
        reason: "heal_discard_energy",
        filter: (host) => hasPsychic(s, host),
      });
    const host = storedHost(s, frame, state.data);
    if (!host) throw Error("missing persisted psychic-energy host");
    return prompt.selectAttachments({
      seat,
      host: host.id,
      reason: "discard_attached_energy",
      filter: psychic(s, host),
    });
  },
  effectExecute({ s, seat, ops: { board: field, flow }, answer, result }) {
    if (!answer) return flow.complete(result(0));
    if (answer.kind === "entity") {
      const host = board(s.players[seat]).find((e) => e.id === answer.entity)!;
      const target = { seat, id: host.id };
      field.heal(target, 80);
      const attachments = host.attachments.filter(psychic(s, host));
      if (attachments.length > 1) return flow.setStepState({ hostId: host.id });
      field.detach(target, attachments[0]!.card);
      return flow.complete(result(1, { selectedTargets: [host.id] }));
    }
    if (answer.kind !== "attachments") throw Error("psychic attachment selection required");
    field.detach({ seat, id: answer.host }, answer.cards[0]!);
    flow.complete(result(1, { selectedTargets: [answer.host] }));
  },
  effectValidateStepState(s, frame, data) {
    const host = storedHost(s, frame, data);
    return (
      Object.keys(data).length === 1 &&
      !!host &&
      host.attachments.filter(psychic(s, host)).length >= 2
    );
  },
};

export const shuffleSelfAndOpponentBench: CardScript = {
  id: "rules.shuffle-self-and-opponent-bench",
  effectPrompt({ s, seat, prompt }) {
    return s.players[seat].active
      ? prompt.selectEntities({ seat: other(seat), zone: "bench", reason: "shuffle_pokemon" })
      : null;
  },
  effectExecute({ s, seat, ops, answer, result }) {
    const active = s.players[seat].active;
    if (!active || answer?.kind !== "entity") return ops.flow.complete(result(0));
    ops.board.leavePlay({ seat, id: active.id }, "deck");
    const { blocked } = ops.board.leavePlay({ seat: other(seat), id: answer.entity }, "deck");
    ops.flow.complete(result(blocked ? 1 : 2, { blocked }));
  },
};
