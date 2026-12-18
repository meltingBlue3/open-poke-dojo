import {
  splitMixSeed,
  shuffle,
  isBasic,
  lookup,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
export function simulateTestHand(
  deckPrintIds: number[],
  content: MatchContentBundle,
  seed: number,
  goingFirst = true,
) {
  if (
    deckPrintIds.length !== 60 ||
    deckPrintIds.some((id) => !content.prints[id] || !lookup(content, id))
  )
    throw Error("invalid deck");
  const random = shuffle(
    { cursor: 0, records: [], source: { version: "xoshiro128ss-v1", seed: splitMixSeed(seed) } },
    "test",
    60,
  );
  const cards = (random.records[0]!.result as number[]).map((i) => deckPrintIds[i]!);
  const hand = cards.slice(0, 7),
    basicIndices = hand.flatMap((id, i) => {
      const d = lookup(content, id);
      return isBasic(d) && !d.setup ? [i] : [];
    });
  const hasOptionalSetupKeep = hand.some((id) => {
    const { setup } = lookup(content, id);
    return setup === "active" || setup === "optional" || (!goingFirst && setup === "second");
  });
  const isMandatoryMulligan = !basicIndices.length && !hasOptionalSetupKeep;
  return {
    hasOptionalSetupKeep,
    isMandatoryMulligan,
    hand,
    prizes: cards.slice(7, 13),
    remainingDeck: cards.slice(13),
    basicIndices,
    hasOrdinaryBasic: !!basicIndices.length,
    isMulligan: isMandatoryMulligan,
  };
}
export function drawNextTestCard(session: ReturnType<typeof simulateTestHand>) {
  const [card, ...remainingDeck] = session.remainingDeck;
  return card === undefined
    ? session
    : { ...session, hand: [...session.hand, card], remainingDeck };
}
export function runTestHandStats(
  deck: number[],
  content: MatchContentBundle,
  seed: number,
  trials: number,
  goingFirst = true,
) {
  if (!Number.isSafeInteger(trials) || trials < 1) throw Error("invalid trials");
  let mandatory = 0,
    hits = 0,
    basics = 0;
  for (let i = 0; i < trials; i++) {
    const s = simulateTestHand(deck, content, seed + i, goingFirst);
    mandatory += Number(s.isMandatoryMulligan);
    hits += Number(s.hasOrdinaryBasic);
    basics += s.basicIndices.length;
  }
  return {
    trials,
    basicRate: hits / trials,
    mulliganRate: mandatory / trials,
    averageOpeningBasics: basics / trials,
  };
}
