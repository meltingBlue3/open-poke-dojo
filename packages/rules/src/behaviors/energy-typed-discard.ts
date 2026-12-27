import {
  attachmentUnits,
  type CardScript,
  type ScriptState,
  type SeatId,
  type ScriptParams,
  type EnergyAttributeCode,
  type CardInstanceId,
  type ResolutionFrame,
} from "@open-poke-dojo/engine";
import { integer, parameters, attribute } from "./parameters.js";

function pool(s: ScriptState, seat: SeatId, p?: ScriptParams) {
  const host = s.players[seat].active;
  if (!host) return [];
  return host.attachments.flatMap((a) => {
    const units = attachmentUnits(s, host, a).filter((u) =>
      u.includes(p?.attribute as EnergyAttributeCode),
    ).length;
    return units ? [{ card: a.card, units }] : [];
  });
}
type Pool = ReturnType<typeof pool>;
const sum = (choices: Pool) => choices.reduce((n, a) => n + a.units, 0);
function selected(f: Readonly<ResolutionFrame>): CardInstanceId[] {
  const data = f.stepState?.kind === "behavior" ? f.stepState.data : undefined;
  return Array.isArray(data?.cards) ? (data.cards as CardInstanceId[]) : [];
}
function remaining(eligible: Pool, cards: CardInstanceId[], p?: ScriptParams) {
  return (
    Math.min(Number(p?.amount), sum(eligible)) - sum(eligible.filter((a) => cards.includes(a.card)))
  );
}
// Each selected Energy card must contribute to the requested units; when a
// multi-unit card alone covers the cost, another card is redundant. Check
// joint feasibility before offering the next card, with no state mutation.
function reachable(eligible: Pool, cards: CardInstanceId[], p?: ScriptParams) {
  const required = Math.min(Number(p?.amount), sum(eligible));
  const picked = eligible.filter((a) => cards.includes(a.card));
  const used = sum(picked);
  const rest = eligible.filter((a) => !cards.includes(a.card));
  for (const m of new Set(eligible.map((a) => a.units))) {
    if (picked.some((a) => a.units < m) || used >= required + m) continue;
    let sums = new Set([used]);
    for (const a of rest.filter((a) => a.units >= m)) {
      const next = [...sums].map((n) => n + a.units).filter((n) => n < required + m);
      sums = new Set([...sums, ...next]);
    }
    if ([...sums].some((n) => n >= required)) return true;
  }
  return required === 0;
}
const typedDiscard: CardScript = {
  id: "std.discard-source-typed-energy",
  validateParams: parameters({ amount: integer(1, 60), attribute }),
  effectPrompt({ s, seat, frame, prompt }, p) {
    const eligible = pool(s, seat, p),
      cards = selected(frame),
      host = s.players[seat].active;
    if (!host || remaining(eligible, cards, p) <= 0) return null;
    return prompt.selectAttachments({
      seat,
      host: host.id,
      reason: "discard_typed_energy",
      filter: (a) =>
        eligible.some((x) => x.card === a.card) &&
        !cards.includes(a.card) &&
        reachable(eligible, [...cards, a.card], p),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }, p) {
    const eligible = pool(s, seat, p),
      host = s.players[seat].active;
    const cards = [...selected(frame), ...(answer?.kind === "attachments" ? answer.cards : [])];
    if (remaining(eligible, cards, p) > 0) return ops.flow.setStepState({ cards });
    const count = host
      ? cards.reduce((n, card) => n + ops.board.detach({ seat, id: host.id }, card), 0)
      : 0;
    ops.flow.complete(result(count));
  },
  effectValidateStepState(s, f, d, p) {
    const cards = d.cards,
      eligible = pool(s, f.controller, p);
    return (
      Object.keys(d).length === 1 &&
      Array.isArray(cards) &&
      cards.length > 0 &&
      new Set(cards).size === cards.length &&
      cards.every((c) => eligible.some((a) => a.card === c)) &&
      remaining(eligible, cards, p) > 0 &&
      reachable(eligible, cards, p)
    );
  },
};
export const energyTypedDiscardScripts: readonly CardScript[] = [typedDiscard];
