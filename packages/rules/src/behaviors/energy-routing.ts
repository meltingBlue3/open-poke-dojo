import {
  board,
  other,
  type AttachmentRecord,
  type CardScript,
  type ScriptState,
  type SeatId,
  Unresolved,
} from "@open-poke-dojo/engine";
import { hasEnergy } from "./energy-filters.js";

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

const poppy: CardScript = {
  id: "w2.poppy",
  canExecuteEffect: (s, seat) =>
    board(s.players[seat]).length > 1 && board(s.players[seat]).some(hasEnergy),
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (!d) return prompt.choose({ values: [0, 1], reason: "move_optional" });
    if (d.stage === "from")
      return prompt.selectEntities({ seat, reason: "transfer_from", filter: hasEnergy });
    const from = board(s.players[seat]).find((h) => h.id === d.from)!;
    if (d.stage === "energy")
      return prompt.selectAttachments({
        seat,
        host: from.id,
        min: 1,
        max: 2,
        reason: "transfer_energy",
        filter: (a) => a.role.endsWith("energy"),
      });
    return prompt.selectEntities({ seat, reason: "transfer_to", filter: (h) => h.id !== from.id });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (answer?.kind === "option") {
      if (answer.option) return ops.flow.setStepState({ stage: "from" });
      return ops.flow.complete(result(0));
    }
    if (answer?.kind === "attachments")
      return ops.flow.setStepState({ stage: "to", from: answer.host, cards: answer.cards });
    if (answer?.kind !== "entity") throw Error("missing host");
    if (d?.stage === "from") return ops.flow.setStepState({ stage: "energy", from: answer.entity });
    const from = board(s.players[seat]).find((h) => h.id === d?.from)!;
    const selected = from.attachments.filter(
      (a) => Array.isArray(d?.cards) && d.cards.includes(a.card),
    );
    const n = selected.filter((a) =>
      ops.board.transfer({ seat, id: from.id }, { seat, id: answer.entity }, a.card),
    ).length;
    ops.flow.complete(result(n));
  },
  effectValidateStepState(s, f, d) {
    const list = board(s.players[f.controller]),
      keys = Object.keys(d).length;
    if (list.length < 2) return false;
    if (d.stage === "from") return keys === 1 && list.some(hasEnergy);
    const from = list.find((h) => h.id === d.from);
    if (!from || !hasEnergy(from)) return false;
    if (d.stage === "energy") return keys === 2;
    const cards = d.cards;
    return (
      d.stage === "to" &&
      keys === 3 &&
      Array.isArray(cards) &&
      cards.length >= 1 &&
      cards.length <= 2 &&
      new Set(cards).size === cards.length &&
      cards.every((c) => from.attachments.some((a) => a.card === c && a.role.endsWith("energy")))
    );
  },
};

const isEnergy = (a: { role: string }) => a.role.endsWith("energy");

const benchEnergies = (s: ScriptState, seat: SeatId) =>
  s.players[seat].bench.flatMap((host) => host.attachments.filter(isEnergy));

const nPlan: CardScript = {
  id: "w3.n-plan",
  canExecuteEffect: (s, seat) => !!s.players[seat].active && benchEnergies(s, seat).length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectAttachments({
      seat,
      min: 1,
      max: 2,
      reason: "transfer_energy",
      filter: (a, h) => h !== s.players[seat].active && isEnergy(a),
    }),
  effectExecute({ s, seat, ops, answer, result }) {
    const active = s.players[seat].active;
    if (!active || answer?.kind !== "attachments") throw Error("missing energy choice");
    let n = 0;
    for (const card of answer.cards) {
      const h = s.players[seat].bench.find((x) => x.attachments.some((a) => a.card === card));
      if (!h) throw Error("missing source");
      if (ops.board.transfer({ seat, id: h.id }, { seat, id: active.id }, card)) n++;
    }
    ops.flow.complete(result(n));
  },
};

export const energyRoutingScripts: readonly CardScript[] = [
  opposingTransfer("std.transfer-opponent-active", true),
  opposingTransfer("std.transfer-opponent-board", false),
  poppy,
  nPlan,
];
