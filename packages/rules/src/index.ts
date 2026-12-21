import {
  validateDeck as check,
  type MatchRuleset,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
export const standardRuleset: MatchRuleset = {
  version: "standard-stage3",
  deckSize: 60,
  benchSize: 5,
  prizeCount: 6,
  copyLimit: 4,
};
export const validateDeck = (deck: number[], content: MatchContentBundle) =>
  check(deck, content, standardRuleset);

import { isBasic, lookup } from "@open-poke-dojo/engine";
export function summarizeDeck(
  entries: { printId: number; count: number }[],
  facts: (printId: number) =>
    | {
        name: string;
        category: string;
        formats?: string[] | undefined;
        basic?: boolean | undefined;
        setup?: string | undefined;
        ruleTags?: string[] | undefined;
      }
    | undefined,
  rules: MatchRuleset,
  format: "standard" | "expanded",
) {
  const missingCards: number[] = [],
    formatViolations: number[] = [],
    copyViolations: string[] = [],
    prismStarViolations: string[] = [],
    aceSpecViolations: number[] = [],
    radiant: number[] = [];
  let totalCards = 0,
    noOrdinaryBasic = true,
    valid = true;
  const counts = new Map<string, number>(),
    aces: number[] = [];
  for (const { printId: id, count } of entries) {
    if (!Number.isSafeInteger(count) || count < 1) {
      valid = false;
      continue;
    }
    totalCards += count;
    const d = facts(id);
    if (!d) {
      missingCards.push(id);
      continue;
    }
    if (!d.formats?.includes(format)) formatViolations.push(id);
    if (d.category === "pokemon" && d.basic && !d.setup) noOrdinaryBasic = false;
    if (d.ruleTags?.includes("radiant")) radiant.push(id, ...(count > 1 ? [id] : []));
    if (d.ruleTags?.includes("ace_spec")) aces.push(id, ...(count > 1 ? [id] : []));
    if (d.category !== "energy" || !d.basic || d.ruleTags?.includes("prism_star")) {
      const n = (counts.get(d.name) ?? 0) + count;
      counts.set(d.name, n);
      if (n > rules.copyLimit) copyViolations.push(d.name);
      if (n > 1 && d.ruleTags?.includes("prism_star")) prismStarViolations.push(d.name);
    }
  }
  if (aces.length > 1) aceSpecViolations.push(...aces);
  return {
    legal:
      valid &&
      totalCards === rules.deckSize &&
      !formatViolations.length &&
      !missingCards.length &&
      !noOrdinaryBasic &&
      !copyViolations.length &&
      !prismStarViolations.length &&
      !aceSpecViolations.length &&
      radiant.length <= 1,
    totalCards,
    missingCards,
    copyViolations,
    formatViolations,
    radiantViolations: radiant.length > 1 ? radiant : [],
    aceSpecViolations,
    prismStarViolations,
    noOrdinaryBasic,
  };
}
export function validateDeckForFormat(
  entries: { printId: number; count: number }[],
  content: MatchContentBundle,
  rules: MatchRuleset,
  format: "standard" | "expanded",
) {
  const result = summarizeDeck(
    entries,
    (id) => {
      const print = content.prints[id];
      if (!print) return;
      const card = lookup(content, id);
      if (!card) return;
      return {
        name: card.name,
        category: card.category,
        formats: print.formats,
        setup: card.setup,
        ruleTags: card.ruleTags,
        basic: card.category === "energy" ? card.basic : isBasic(card),
      };
    },
    rules,
    format,
  );
  return {
    ...result,
    legal:
      result.legal &&
      check(
        entries.flatMap(({ printId, count }) => Array<number>(count).fill(printId)),
        content,
        { ...rules, format },
      ),
  };
}
export type * from "./admission/types.js";
export { assessDeck } from "./admission/deck.js";
export { materialize, assessPair, publicPairDecision } from "./admission/pair.js";
