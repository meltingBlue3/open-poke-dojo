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

/** Practice-only draw. Public catalogs can supply setup eligibility without
 * downloading executable definitions or using a live match's randomness. */
export function dealTestHand(
  deckPrintIds: number[],
  seed: number,
  eligibility: (id: number) => { basic: boolean; optional: boolean },
) {
  if (deckPrintIds.length !== 60) throw Error("invalid deck");
  const setup = new Map([...new Set(deckPrintIds)].map((id) => [id, eligibility(id)]));
  const random = shuffle(
    { cursor: 0, records: [], source: { version: "xoshiro128ss-v1", seed: splitMixSeed(seed) } },
    "test",
    60,
  );
  const cards = (random.records[0]!.result as number[]).map((i) => deckPrintIds[i]!);
  const hand = cards.slice(0, 7),
    basicIndices = hand.flatMap((id, i) => (setup.get(id)!.basic ? [i] : []));
  const hasOptionalSetupKeep = hand.some((id) => setup.get(id)!.optional);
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
  return testHandStats(trials, (i) => simulateTestHand(deck, content, seed + i, goingFirst));
}
export function testHandStats(
  trials: number,
  deal: (i: number) => ReturnType<typeof dealTestHand>,
) {
  if (!Number.isSafeInteger(trials) || trials < 1) throw Error("invalid trials");
  let mandatory = 0,
    hits = 0,
    basics = 0;
  for (let i = 0; i < trials; i++) {
    const s = deal(i);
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
