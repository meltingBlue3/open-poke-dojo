import {
  validateDeck as check,
  type MatchRuleset,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
export const standardRuleset: MatchRuleset = {
  version: "standard-stage2",
  deckSize: 60,
  benchSize: 5,
  prizeCount: 6,
  copyLimit: 4,
};
export const validateDeck = (deck: number[], content: MatchContentBundle) =>
  check(deck, content, standardRuleset);
