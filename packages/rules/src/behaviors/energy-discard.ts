import {
  board,
  definition,
  other,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { makeDiscardEnergyFromOpponentScript } from "./combinators.js";

// RefCodec requires a real first host for attachment answers. Offer zero before the
// nonempty selection so passing never decodes a fictitious host or reveals a choice.
const discardBoard: CardScript = {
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

const rain: CardScript = {
  id: "rules.make-it-rain",
  effectPrompt({ s, seat, prompt }) {
    return prompt.selectCards({
      seat,
      zone: "hand",
      reason: "discard_energy",
      min: 0,
      max: s.players[seat].hand.length,
      filter: (id) => {
        const d = definition(s, id);
        return d.category === "energy" && d.basic;
      },
    });
  },
  effectExecute({ seat, answer, ops, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.flow.complete(
      result(ops.zones.move({ seat, from: "hand", to: "discard", cards, reveal: "public" })),
    );
  },
};

const specialHosts = (s: ScriptState, seat: SeatId) =>
  board(s.players[other(seat)]).filter((h) =>
    h.attachments.some((a) => a.role === "special_energy"),
  );

const giacomo: CardScript = {
  id: "w3.giacomo",
  canExecuteEffect: (s, seat) => specialHosts(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const chosen = Array.isArray(d?.cards) ? d.cards : [];
    const host = specialHosts(s, seat)[chosen.length];
    if (!host) return null;
    return prompt.selectAttachments({
      seat: other(seat),
      host: host.id,
      reason: "discard_special_energy",
      filter: (a) => a.role === "special_energy",
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    if (answer?.kind !== "attachments") throw Error("missing attachment");
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const hosts = specialHosts(s, seat);
    const cards = [...(Array.isArray(d?.cards) ? d.cards : []), ...answer.cards];
    if (cards.length < hosts.length) return ops.flow.setStepState({ cards });
    let n = 0;
    for (const [i, h] of hosts.entries()) {
      const card = h.attachments.find((a) => a.role === "special_energy" && a.card === cards[i]);
      if (!card) throw Error("missing selected special energy");
      n += ops.board.detach({ seat: other(seat), id: h.id }, card.card);
    }
    ops.flow.complete(result(n));
  },
  effectValidateStepState(s, f, d) {
    const hosts = specialHosts(s, f.controller);
    const cards = d.cards;
    return (
      Object.keys(d).length === 1 &&
      Array.isArray(cards) &&
      cards.length > 0 &&
      cards.length < hosts.length &&
      cards.every((c, i) =>
        hosts[i]!.attachments.some((a) => a.role === "special_energy" && a.card === c),
      )
    );
  },
};

const discardBench: CardScript = {
  id: "std.discard-bench-energy-count",
  effectPrompt({ s, seat, frame, prompt }) {
    if (!s.players[seat].bench.some((h) => h.attachments.some((a) => a.role.endsWith("energy"))))
      return null;
    if (!frame.stepState)
      return prompt.choose({ reason: "discard_attached_energy", values: [0, 1] });
    return prompt.selectAttachments({
      seat,
      min: 1,
      max: 2,
      reason: "discard_attached_energy",
      filter: (a, h) => h !== s.players[seat].active && a.role.endsWith("energy"),
    });
  },
  effectExecute({ s, seat, ops, result, answer }) {
    if (answer?.kind === "option" && answer.option) return ops.flow.setStepState({ select: true });
    let n = 0;
    if (answer?.kind === "attachments")
      for (const card of answer.cards) {
        const h = s.players[seat].bench.find((h) => h.attachments.some((a) => a.card === card));
        if (h) n += ops.board.detach({ seat, id: h.id }, card);
      }
    ops.flow.complete(result(n));
  },
  effectValidateStepState: (s, f, d) =>
    Object.keys(d).length === 1 &&
    d.select === true &&
    s.players[f.controller].bench.some((h) => h.attachments.some((a) => a.role.endsWith("energy"))),
};
export const energyDiscardScripts: readonly CardScript[] = [
  discardBench,
  discardBoard,
  rain,
  giacomo,
  makeDiscardEnergyFromOpponentScript({ id: "w2.hammer", specialOnly: false }),
  makeDiscardEnergyFromOpponentScript({ id: "w2.enhanced", specialOnly: true }),
];
