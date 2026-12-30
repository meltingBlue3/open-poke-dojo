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
export const validateDeck = (deck: string[], content: MatchContentBundle) =>
  check(deck, content, standardRuleset);

import { isBasic, lookup } from "@open-poke-dojo/engine";
export function summarizeDeck(
  entries: { printId: string; count: number }[],
  facts: (printId: string) =>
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
  format: string,
) {
  const missingCards: string[] = [],
    formatViolations: string[] = [],
    copyViolations: string[] = [],
    prismStarViolations: string[] = [],
    aceSpecViolations: string[] = [],
    radiant: string[] = [];
  let totalCards = 0,
    noOrdinaryBasic = true,
    valid = true;
  const counts = new Map<string, number>(),
    aces: string[] = [];
  function countCopies(d: NonNullable<ReturnType<typeof facts>>, count: number) {
    if (d.category !== "energy" || !d.basic || d.ruleTags?.includes("prism_star")) {
      const n = (counts.get(d.name) ?? 0) + count;
      counts.set(d.name, n);
      if (n > rules.copyLimit) copyViolations.push(d.name);
      if (n > 1 && d.ruleTags?.includes("prism_star")) prismStarViolations.push(d.name);
    }
  }
  function recordFacts(id: string, count: number, d: NonNullable<ReturnType<typeof facts>>) {
    if (!d.formats?.includes(format)) formatViolations.push(id);
    if (d.category === "pokemon" && d.basic && !d.setup) noOrdinaryBasic = false;
    if (d.ruleTags?.includes("radiant")) radiant.push(id, ...(count > 1 ? [id] : []));
    if (d.ruleTags?.includes("ace_spec")) aces.push(id, ...(count > 1 ? [id] : []));
    countCopies(d, count);
  }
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
    recordFacts(id, count, d);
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
  entries: { printId: string; count: number }[],
  content: MatchContentBundle,
  rules: MatchRuleset,
  format: string,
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
        entries.flatMap(({ printId, count }) => Array<string>(count).fill(printId)),
        content,
        { ...rules, format },
      ),
  };
}
export { materialize, type MatchMaterial } from "./admission/pair.js";
export { DEFAULT_RULE_SCRIPTS, createRulesScriptSet, rulesPosition } from "./behaviors/index.js";
