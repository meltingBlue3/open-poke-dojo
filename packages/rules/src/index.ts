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
export function validateDeckForFormat(
  entries: { printId: number; count: number }[],
  content: MatchContentBundle,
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
    ids: number[] = [],
    aces: number[] = [];
  for (const { printId: id, count } of entries) {
    if (!Number.isSafeInteger(count) || count < 1) {
      valid = false;
      continue;
    }
    totalCards += count;
    const print = content.prints[id];
    if (!print || !lookup(content, id)) {
      missingCards.push(id);
      continue;
    }
    const d = lookup(content, id);
    if (!print.formats?.includes(format)) formatViolations.push(id);
    if (isBasic(d) && !d.setup) noOrdinaryBasic = false;
    if (d.ruleTags?.includes("radiant")) radiant.push(id, ...(count > 1 ? [id] : []));
    if (d.ruleTags?.includes("ace_spec")) aces.push(id, ...(count > 1 ? [id] : []));
    if (d.category !== "energy" || !d.basic || d.ruleTags?.includes("prism_star")) {
      const n = (counts.get(d.name) ?? 0) + count;
      counts.set(d.name, n);
      if (n > rules.copyLimit) copyViolations.push(d.name);
      if (n > 1 && d.ruleTags?.includes("prism_star")) prismStarViolations.push(d.name);
    }
    if (totalCards <= rules.deckSize) ids.push(...Array<number>(count).fill(id));
  }
  if (aces.length > 1) aceSpecViolations.push(...aces);
  return {
    legal:
      valid &&
      totalCards === rules.deckSize &&
      !formatViolations.length &&
      check(ids, content, { ...rules, format }),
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
export type * from "./admission/types.js";
export { assessDeck } from "./admission/deck.js";
export { assessPair, publicPairDecision } from "./admission/pair.js";
