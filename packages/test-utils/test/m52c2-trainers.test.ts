import { expect, test } from "vitest";
import { lookup, readMatch } from "@open-poke-dojo/engine";
import { active, stadium } from "./scenarios.js";
import {
  assertPrivatePrompt,
  candidate,
  checked,
  currentPrompt,
  formal,
  legalTrainer,
  opening,
  onlyActorInspected,
  pickTarget,
  printIds,
  rejected,
  rules,
  seeded,
  select,
  trainerAction,
  use,
  attach,
  cycle,
  pass,
} from "./m52c2-fixture.js";

test("Y588 rejects declaration with no Pokemon in discard", () =>
  rules(() => {
    const s = opening(seeded(formal([209, 5228])));
    rejected(s, trainerAction(s, 5228));
  }));
test.each([false, true])(
  "Y588 searches only same-name Pokemon; match exists=%s and zero selection shuffles",
  (matching) =>
    rules(() => {
      const c = formal(
        [209, 30016, 5228],
        [31030],
        [{ kind: "discard_top", side: "self", count: 1 }],
      );
      c.decks.A[14] = 9100;
      c.decks.A[15] = matching ? 9100 : 209;
      let s = checked(use(opening(seeded(c))));
      expect(printIds(s, s.players.A.discard)).toContain(9100);
      expect(legalTrainer(s, 5228)).toBe(true);
      const epoch = s.players.A.deckEpoch;
      s = checked(use(s, 5228));
      expect(currentPrompt(s)).toMatchObject({
        kind: "select_cards",
        zone: "deck",
        allowZero: true,
      });
      const options = currentPrompt(s).options;
      expect(options).toHaveLength(matching ? 1 : 0);
      assertPrivatePrompt(s);
      const skipped = select(s);
      expect(skipped.players.A.deckEpoch).toBeGreaterThan(epoch);
      if (matching) {
        const selected = select(s, candidate(s, 9100));
        expect(printIds(selected, selected.players.A.hand)).toContain(9100);
        expect(selected.players.A.deckEpoch).toBeGreaterThan(epoch);
      }
    }),
);
test("Y586 cannot be played with no effective Psychic Energy", () =>
  rules(() => {
    const s = attach(opening(seeded(formal([209, 5225, 1]))), 1);
    rejected(s, trainerAction(s, 5225));
  }));
function healReady(two: boolean) {
  const c = formal(
    [31030, 5225, 5, 5, 30016],
    [31030],
    [
      { kind: "select_target", side: "self", zone: "active" },
      { kind: "place_counter", count: 10 },
    ],
  );
  let s = attach(opening(seeded(c)), 5);
  if (two) s = attach(cycle(s), 5);
  s = pickTarget(checked(use(s)));
  expect(active(s).damageCounters).toBe(10);
  return s;
}
test.each([false, true])(
  "Y586 heals then discards exactly one effective Psychic attachment; multiple=%s",
  (two) =>
    rules(() => {
      let s = checked(use(healReady(two), 5225));
      expect(currentPrompt(s)).toMatchObject({ kind: "select_target", targetSeat: "A" });
      s = pickTarget(s);
      expect(active(s).damageCounters).toBe(2);
      if (two) {
        expect(currentPrompt(s)).toMatchObject({
          kind: "select_cards",
          zone: "attachment",
          exact: 1,
        });
        expect(currentPrompt(s).options).toHaveLength(2);
        assertPrivatePrompt(s);
        const second = String(currentPrompt(s).options[1]);
        s = select(s, second);
      }
      expect(active(s).attachments).toHaveLength(two ? 1 : 0);
      expect(printIds(s, s.players.A.discard)).toContain(5);
    }),
);
test.each([false, true])(
  "Y591 pays 2, privately inspects rival, optionally chooses trainer=%s",
  (hasTrainer) =>
    rules(() => {
      const c = formal([209, 5231, 1, 1], hasTrainer ? [31030, 31031] : [31030]);
      let s = cycle(opening(seeded(c)));
      const hand = s.players.B.hand.slice();
      const topDeck = s.players.B.deck.slice();
      const epoch = s.players.B.epoch;
      s = checked(use(s, 5231));
      expect(currentPrompt(s)).toMatchObject({ kind: "select_cards", exact: 2 });
      s = select(s, ...currentPrompt(s).options.slice(0, 2).map(String));
      expect(currentPrompt(s).candidates?.map((c) => c.print)).toEqual(printIds(s, hand));
      expect(currentPrompt(s).options).toHaveLength(hasTrainer ? 1 : 0);
      assertPrivatePrompt(s);
      s = select(s, ...(hasTrainer ? [candidate(s, 31031)] : []));
      onlyActorInspected(s);
      if (hasTrainer) {
        expect(s.players.B.hand).toHaveLength(hand.length - 1);
        expect(printIds(s, s.players.B.deck)).toEqual([...printIds(s, topDeck), 31031]);
        expect(s.players.B.epoch).toBeGreaterThan(epoch);
      } else expect(s.players.B.hand).toEqual(hand);
    }),
);
test("Y591 rejects empty opponent hand or insufficient payment", () =>
  rules(() => {
    const c = formal([209, 5231], [31030, 30016], [{ kind: "discard_hand" }]);
    let s = pass(opening(seeded(c)));
    s = checked(use(s));
    s = pass(s);
    rejected(s, trainerAction(s, 5231));

    const paid = formal([209, 5231, 209, 209, 209, 9100, 9100], [31030]);
    let ready = opening(seeded(paid), [2, 3, 4, 5, 6]);
    // The first player still cannot play a Supporter before the first turn is complete;
    // consume all but one otherwise payable card using a legal attachment on each own turn.
    ready = attach(ready, 1);
    ready = attach(cycle(ready), 1);
    expect(ready.players.A.hand).toEqual([ready.players.A.hand[0]]);
    expect(ready.players.A.hand.map((x) => ready.instances[x]!.printId)).toEqual([5231]);
    rejected(ready, trainerAction(ready, 5231));
  }));

test("Y586 rejects a special Psychic provider once its effect is suppressed", () =>
  rules(() => {
    const c = formal([209, 5225, 30001, 9632]);
    const e = lookup(c.content, 30001);
    if (e.category !== "energy") throw Error("fixture");
    e.energyProfile = { units: [[5]] };
    let s = checked(attach(opening(seeded(c)), 30001));
    expect(legalTrainer(s, 5225)).toBe(true);
    s = checked(stadium(s, 9632));
    rejected(s, trainerAction(s, 5225));
  }));
test("Y591 paired hidden Trainer variants are indistinguishable to public audiences", () =>
  rules(() => {
    const prompt = (print: number) => {
      const s = checked(
        use(cycle(opening(seeded(formal([209, 5231, 1, 1], [31030, print])))), 5231),
      );
      return select(s, ...currentPrompt(s).options.slice(0, 2).map(String));
    };
    const a = prompt(31031),
      b = prompt(31004);
    const doneA = select(a, candidate(a, 31031)),
      doneB = select(b, candidate(b, 31004));
    for (const role of ["spectator", "public_replay"] as const) {
      expect(readMatch(a, { role })).toEqual(readMatch(b, { role }));
      expect(readMatch(doneA, { role })).toEqual(readMatch(doneB, { role }));
    }
  }));
