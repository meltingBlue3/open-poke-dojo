import { effectPrompt, validEffectChoice } from "../choices/effect.js";
import { mandatoryCost, other, attackSlots, type SeatId } from "../domain/content.js";
import {
  canonical,
  type Action,
  type MatchState,
  type Decision,
  type PlayerPrompt,
} from "../state/model.js";
import {
  board,
  basics,
  definition,
  energyUnits,
  pokemon,
  ref,
  retreatCost,
} from "../state/queries.js";
import { matchEnergy } from "../energy/matcher.js";
export function legalActions(s: MatchState, seat: SeatId): Action[] {
  if (s.next.type !== "action" || s.next.seat !== seat || s.window !== "M") return [];
  const p = s.players[seat],
    active = p.active!,
    actions: Action[] = [{ kind: "pass" }];
  p.hand.forEach((id, i) => {
    const card = ref(s, seat, i);
    const d = definition(s, id);
    if (d.category === "trainer") {
      if (d.subtype !== "item" && (d.subtype !== "supporter" || p.supporterUsed || s.turn === 1))
        return;
      const opponent = s.players[other(seat)];
      const sources = d.pairPlayCount ?? 1,
        remaining = p.hand.length - sources;
      // Paired checks need an explicit ruling on the number of checks and disposal.
      if (s.config.rules.trainerCheck && sources > 1) return;
      if (remaining < mandatoryCost(d.effect)) return;
      if (
        !{
          deck: p.deck.length,
          hand_or_deck: p.deck.length || remaining,
          bench: p.bench.length,
          opponent_bench: opponent.bench.length,
          either_bench: p.bench.length || opponent.bench.length,
          none: true,
        }[d.requires]
      )
        return;
      if (sources === 1) actions.push({ kind: "trainer", cards: [card] });
      else
        p.hand.forEach((x, j) => {
          if (j > i && definition(s, x).gameplayId === d.gameplayId)
            actions.push({ kind: "trainer", cards: [card, ref(s, seat, j)] });
        });
    } else if (d.category === "pokemon") {
      if (p.bench.length < 5) actions.push({ kind: "play", card });
    } else if (!p.attached)
      board(p).forEach((_, target) => actions.push({ kind: "attach", card, target }));
  });
  if (active.statuses.some((x) => x === "sleep" || x === "paralysis")) return actions;
  if (s.turn > 1)
    for (const a of attackSlots(pokemon(s, active))?.values() ?? [])
      if (matchEnergy(a.cost, energyUnits(s, active)))
        actions.push({ kind: "attack", attack: a.id });
  if (!p.retreated && p.bench.length) {
    const cost = retreatCost(s, active);
    function choose(start: number, discard: number[]) {
      if (discard.length === cost) {
        p.bench.forEach((_, bench) => actions.push({ kind: "retreat", bench, discard }));
        return;
      }
      for (let i = start; i < active.attachments.length; i++) choose(i + 1, [...discard, i]);
    }
    choose(0, []);
  }
  return actions;
}
export function promptFor(s: MatchState, seat: SeatId, kind: Decision["kind"]): PlayerPrompt {
  const p = s.players[seat],
    base = { seat, kind, generation: s.observerPromptSeq[seat], max: 1 };
  switch (kind) {
    default: {
      const prompt = effectPrompt(s);
      if (!prompt) throw Error("missing effect prompt");
      return prompt;
    }
    case "placement":
    case "supplement":
      return { ...base, options: basics(s, seat), max: 5 - p.bench.length };
    case "order":
      return { ...base, options: ["first", "second"] };
    case "bonus":
      return { ...base, options: [], max: p.mulliganBonusMax };
    case "promote":
      return { ...base, options: p.bench.map((_, i) => i) };
    case "prize": {
      const exact = s.pendingPrizes.filter((x) => x.seat === seat).length;
      return {
        ...base,
        min: exact,
        max: exact,
        exact,
        uniqueEntities: true,
        options: p.prizes.filter((x) => x.card).map((x) => x.slot),
      };
    }
  }
}
export function allowed(p: PlayerPrompt, d: Decision) {
  if (!d || p.kind !== d.kind) return false;
  switch (d.kind) {
    default:
      return validEffectChoice(p, d);
    case "placement":
    case "supplement": {
      if (!Array.isArray(d.bench) || d.bench.length > p.max) return false;
      const cards = d.kind === "placement" ? [d.active, ...d.bench] : d.bench;
      return new Set(cards).size === cards.length && cards.every((x) => p.options.includes(x));
    }
    case "order":
      return p.options.includes(d.choice);
    case "bonus":
      return Number.isInteger(d.count) && d.count >= 0 && d.count <= p.max;
    case "promote":
      return p.options.includes(d.bench);
    case "prize": {
      if ("slots" in d && "slot" in d) return false;
      const slots = "slots" in d ? d.slots : [d.slot];
      return (
        Array.isArray(slots) &&
        slots.length === p.exact &&
        new Set(slots).size === slots.length &&
        [...slots].every((x) => p.options.includes(x))
      );
    }
  }
}
export const isLegal = (s: MatchState, seat: SeatId, a: Action) =>
  legalActions(s, seat).some((x) => canonical(x) === canonical(a));
