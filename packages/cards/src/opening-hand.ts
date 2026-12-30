import { splitMixSeed, shuffle } from "@open-poke-dojo/engine";

/** Practice-only draw. Public catalogs can supply setup eligibility without
 * downloading executable definitions or using a live match's randomness. */
export function dealTestHand(
  deckPrintIds: string[],
  seed: number,
  eligibility: (id: string) => { basic: boolean; optional: boolean },
) {
  if (deckPrintIds.length !== 60) throw Error("invalid deck");
  const setup = new Map([...new Set(deckPrintIds)].map((id) => [id, eligibility(id)]));
  const random = shuffle({ version: "xoshiro128ss-v1", seed: splitMixSeed(seed) }, "test", 60);
  const cards = (random.record.result as number[]).map((i) => deckPrintIds[i]!);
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
export function drawNextTestCard(session: ReturnType<typeof dealTestHand>) {
  const [card, ...remainingDeck] = session.remainingDeck;
  return card === undefined
    ? session
    : { ...session, hand: [...session.hand, card], remainingDeck };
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
