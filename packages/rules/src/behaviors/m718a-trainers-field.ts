import { board, other, type CardScript } from "@open-poke-dojo/engine";
const fan: CardScript = {
  id: "std.fan-transfer",
  didTakeAttackDamage: ({ s, seat, host, target, damage }) =>
    damage > 0 && host === target && target === s.players[seat].active,
  effectPrompt({ s, seat, frame, prompt }) {
    const rival = other(seat),
      p = s.players[rival],
      attacker = board(p).find((e) => e.id === s.progress.strike?.user);
    if (!attacker || !p.bench.length) return null;
    if (frame.stepState)
      return prompt.selectEntities({ seat: rival, zone: "bench", reason: "transfer_energy" });
    return prompt.selectAttachments({
      seat: rival,
      host: attacker.id,
      filter: (a) => a.role.endsWith("energy"),
      reason: "transfer_energy",
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    if (answer?.kind === "attachments") return ops.flow.setStepState({ card: answer.cards[0] });
    const rival = other(seat),
      attacker = board(s.players[rival]).find((e) => e.id === s.progress.strike?.user);
    const state = frame.stepState,
      id = state?.kind === "behavior" ? state.data.card : null;
    const energy = attacker?.attachments.find((a) => a.card === id && a.role.endsWith("energy"));
    const moved =
      answer?.kind === "entity" &&
      attacker &&
      energy &&
      ops.board.transfer(
        { seat: rival, id: attacker.id },
        { seat: rival, id: answer.entity },
        energy.card,
      );
    ops.flow.complete(result(moved ? 1 : 0));
  },
  effectValidateStepState(s, f, d) {
    const p = s.players[other(f.controller)],
      attacker = board(p).find((e) => e.id === s.progress.strike?.user);
    return (
      Object.keys(d).length === 1 &&
      p.bench.length > 0 &&
      !!attacker?.attachments.some((a) => a.card === d.card && a.role.endsWith("energy"))
    );
  },
};
const brother: CardScript = {
  id: "std.detach-one-each",
  canExecuteEffect: (s, seat) =>
    board(s.players[other(seat)]).some((h) =>
      h.attachments.some((a) => a.role === "pokemon_tool" || a.role === "special_energy"),
    ),
  effectPrompt({ s, seat, frame, prompt }) {
    const rival = other(seat),
      d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (!d)
      return prompt.selectEntities({
        seat: rival,
        reason: "detach_equipment",
        filter: (h) =>
          h.attachments.some((a) => a.role === "pokemon_tool" || a.role === "special_energy"),
      });
    const h = board(s.players[rival]).find((e) => e.id === d.host);
    if (!h) return null;
    const role =
      !d.tool && h.attachments.some((a) => a.role === "pokemon_tool")
        ? "pokemon_tool"
        : "special_energy";
    return prompt.selectAttachments({
      seat: rival,
      host: h.id,
      reason: "detach_equipment",
      filter: (a) => a.role === role,
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    const rival = other(seat),
      d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (answer?.kind === "entity") return ops.flow.setStepState({ host: answer.entity });
    const h = board(s.players[rival]).find((e) => e.id === d?.host);
    if (!h || answer?.kind !== "attachments") throw Error("missing equipment");
    const id = answer.cards[0]!,
      isTool = h.attachments.some((a) => a.card === id && a.role === "pokemon_tool");
    if (isTool && h.attachments.some((a) => a.role === "special_energy"))
      return ops.flow.setStepState({ host: h.id, tool: id });
    const tool = h.attachments.find((a) => a.card === d?.tool);
    const host = { seat: rival, id: h.id };
    const n = (tool ? ops.board.detach(host, tool.card) : 0) + ops.board.detach(host, id);
    ops.flow.complete(result(n));
  },
  effectValidateStepState(s, f, d) {
    const h = board(s.players[other(f.controller)]).find((e) => e.id === d.host);
    if (!h) return false;
    if (Object.keys(d).length === 1)
      return h.attachments.some((a) => a.role === "pokemon_tool" || a.role === "special_energy");
    return (
      Object.keys(d).length === 2 &&
      h.attachments.some((a) => a.card === d.tool && a.role === "pokemon_tool") &&
      h.attachments.some((a) => a.role === "special_energy")
    );
  },
};
export const m718aField: readonly CardScript[] = [fan, brother];
