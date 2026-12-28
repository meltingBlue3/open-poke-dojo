import {
  attachmentUnits,
  other,
  type CardInstanceId,
  type CardScript,
  type ResolutionFrame,
  type ScriptParams,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { integer, parameters } from "./parameters.js";

// Two units require either a single multi-unit card or two one-unit cards.
// Freeze the first choice until the whole payment is known.
function returnEnergy(id: string, amount: 1 | 2, rival = false): CardScript {
  return {
    id,
    effectPrompt({ s, seat, frame, prompt }) {
      const owner = rival ? other(seat) : seat,
        host = s.players[owner].active;
      if (!host) return null;
      const first = frame.stepState?.kind === "behavior" ? frame.stepState.data.first : undefined;
      const singles = host.attachments.filter(
        (a) => attachmentUnits(s, host, a).length === 1,
      ).length;
      const total = host.attachments.flatMap((a) => attachmentUnits(s, host, a)).length;
      return prompt.selectAttachments({
        seat: owner,
        host: host.id,
        reason: "return_attachment",
        filter: (a) => {
          const units = attachmentUnits(s, host, a).length;
          if (first) return a.card !== first && units === 1;
          return (
            (units >= Math.min(total, amount) && units > 0) ||
            (amount === 2 && units === 1 && singles >= 2)
          );
        },
      });
    },
    effectExecute({ s, seat, frame, ops, result, answer }) {
      const owner = rival ? other(seat) : seat,
        host = s.players[owner].active;
      if (!host || answer?.kind !== "attachments") return ops.flow.complete(result(0));
      const card = answer.cards[0]!,
        a = host.attachments.find((x) => x.card === card)!;
      const step = frame.stepState;
      const first =
        step?.kind === "behavior"
          ? host.attachments.find((x) => x.card === step.data.first)
          : undefined;
      if (
        !first &&
        amount === 2 &&
        attachmentUnits(s, host, a).length === 1 &&
        host.attachments.some((x) => x !== a && attachmentUnits(s, host, x).length === 1)
      )
        return ops.flow.setStepState({ first: card });
      const target = { seat: owner, id: host.id };
      const n = first ? ops.board.detach(target, first.card, "hand") : 0;
      ops.flow.complete(result(n + ops.board.detach(target, card, "hand")));
    },
    effectValidateStepState(s, f, d) {
      const h = s.players[rival ? other(f.controller) : f.controller].active;
      if (!h || amount !== 2 || Object.keys(d).length !== 1) return false;
      const singles = h.attachments.filter((a) => attachmentUnits(s, h, a).length === 1);
      return singles.length >= 2 && singles.some((a) => a.card === d.first);
    },
  };
}

const returnAll: CardScript = {
  id: "std.return-all-energy-bonus",
  effectPrompt: ({ prompt }) => prompt.choose({ reason: "move_optional", values: [0, 1] }),
  effectExecute({ s, seat, ops, result, answer }) {
    const h = s.players[seat].active;
    let n = 0;
    if (h && answer?.kind === "option" && answer.option)
      for (const a of h.attachments.filter((a) => a.role.endsWith("energy")))
        n += ops.board.detach({ seat, id: h.id }, a.card, "hand");
    ops.flow.complete(result(Number(n > 0)));
  },
};

function activeEnergyPool(s: ScriptState, seat: SeatId) {
  const host = s.players[seat].active;
  if (!host) return [];
  return host.attachments.flatMap((a) => {
    const units = attachmentUnits(s, host, a).length;
    return units ? [{ card: a.card, units }] : [];
  });
}
type EnergyPool = ReturnType<typeof activeEnergyPool>;
const sumUnits = (pool: EnergyPool) => pool.reduce((n, item) => n + item.units, 0);
function chosenCards(frame: Readonly<ResolutionFrame>): CardInstanceId[] {
  const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
  return Array.isArray(data?.cards) ? (data.cards as CardInstanceId[]) : [];
}
function reachableExact(pool: EnergyPool, cards: CardInstanceId[], required: number) {
  const picked = pool.filter((a) => cards.includes(a.card));
  const used = sumUnits(picked);
  const rest = pool.filter((a) => !cards.includes(a.card));
  for (const m of new Set(pool.map((a) => a.units))) {
    if (picked.some((a) => a.units < m) || used >= required + m) continue;
    let sums = new Set([used]);
    for (const a of rest.filter((a) => a.units >= m)) {
      const next = [...sums].map((n) => n + a.units).filter((n) => n < required + m);
      sums = new Set([...sums, ...next]);
    }
    if ([...sums].some((n) => n >= required)) return true;
  }
  return false;
}
const optionalShuffleSourceEnergy: CardScript = {
  id: "std.optional-shuffle-source-energy",
  validateParams: parameters({ amount: integer(1, 60) }),
  effectPrompt({ s, seat, frame, prompt }, p?: ScriptParams) {
    const host = s.players[seat].active;
    const required = Number(p?.amount);
    const pool = activeEnergyPool(s, seat);
    if (!host || sumUnits(pool) < required) return null;
    if (frame.stepState?.kind !== "behavior")
      return prompt.choose({ values: [0, 1], reason: "move_optional" });
    const cards = chosenCards(frame);
    const used = sumUnits(pool.filter((a) => cards.includes(a.card)));
    if (used >= required) return null;
    return prompt.selectAttachments({
      seat,
      host: host.id,
      reason: "shuffle_energy",
      filter: (a) =>
        pool.some((x) => x.card === a.card) &&
        !cards.includes(a.card) &&
        reachableExact(pool, [...cards, a.card], required),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }, p?: ScriptParams) {
    const host = s.players[seat].active;
    const required = Number(p?.amount);
    if (!host) return ops.flow.complete(result(0));
    if (frame.stepState?.kind !== "behavior") {
      if (answer?.kind === "option" && answer.option === 1)
        return ops.flow.setStepState({ cards: [] });
      return ops.flow.complete(result(0));
    }
    const pool = activeEnergyPool(s, seat);
    const cards = [...chosenCards(frame), ...(answer?.kind === "attachments" ? answer.cards : [])];
    const used = sumUnits(pool.filter((a) => cards.includes(a.card)));
    if (used < required) return ops.flow.setStepState({ cards });
    let count = 0;
    for (const card of cards)
      count += ops.board.detach({ seat, id: host.id }, card, "deck_shuffle");
    ops.flow.complete(result(count));
  },
  effectValidateStepState(s, frame, data, p?: ScriptParams) {
    const cards = data.cards;
    const required = Number(p?.amount);
    const pool = activeEnergyPool(s, frame.controller);
    if (
      Object.keys(data).length !== 1 ||
      !Array.isArray(cards) ||
      new Set(cards).size !== cards.length ||
      sumUnits(pool) < required
    )
      return false;
    if (!cards.every((c) => pool.some((a) => a.card === c))) return false;
    const used = sumUnits(pool.filter((a) => cards.includes(a.card)));
    return used < required && reachableExact(pool, cards as CardInstanceId[], required);
  },
};

export const energyReturnScripts: readonly CardScript[] = [
  returnEnergy("std.return-one-energy", 1),
  returnEnergy("std.return-two-energy", 2),
  returnEnergy("std.return-rival-energy", 1, true),
  returnEnergy("std.return-two-rival-energy", 2, true),
  returnAll,
  optionalShuffleSourceEnergy,
];
