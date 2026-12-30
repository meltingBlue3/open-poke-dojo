import { dealTestHand, testHandStats } from "@open-poke-dojo/cards/client";
import { isBasic, lookup, type MatchContentBundle } from "@open-poke-dojo/engine";
export function simulateTestHand(
  deckPrintIds: string[],
  content: MatchContentBundle,
  seed: number,
  goingFirst = true,
) {
  return dealTestHand(deckPrintIds, seed, (id) => {
    if (!content.prints[id]) throw Error("invalid deck");
    const card = lookup(content, id);
    if (!card) throw Error("invalid deck");
    const { setup } = card;
    return {
      basic: isBasic(card) && !setup,
      optional: setup === "active" || setup === "optional" || (!goingFirst && setup === "second"),
    };
  });
}

export function runTestHandStats(
  deck: string[],
  content: MatchContentBundle,
  seed: number,
  trials: number,
  goingFirst = true,
) {
  return testHandStats(trials, (i) => simulateTestHand(deck, content, seed + i, goingFirst));
}
