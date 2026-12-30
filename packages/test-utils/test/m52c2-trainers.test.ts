import { expect, test } from "vitest";
import { lookup } from "@open-poke-dojo/engine";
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
  readFormal,
  seeded,
  select,
  trainerAction,
  use,
  attach,
  cycle,
  pass,
} from "./m52c2-fixture.js";

test("GC-001826 rejects declaration with no Pokemon in discard", () => {
  const s = opening(seeded(formal(["cn:209", "cn:5228"])));
  rejected(s, trainerAction(s, "cn:5228"));
});
test.each([false, true])(
  "GC-001826 searches only same-name Pokemon; match exists=%s and zero selection shuffles",
  (matching) => {
    const c = formal(
      ["cn:209", "cn:30016", "cn:5228"],
      ["cn:31030"],
      [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 1 } }],
    );
    c.decks.A[14] = "cn:9100";
    c.decks.A[15] = matching ? "cn:9100" : "cn:209";
    let s = checked(use(opening(seeded(c))));
    expect(printIds(s, s.players.A.discard)).toContain("cn:9100");
    expect(legalTrainer(s, "cn:5228")).toBe(true);
    const epoch = s.players.A.deckEpoch;
    s = checked(use(s, "cn:5228"));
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
      const selected = select(s, candidate(s, "cn:9100"));
      expect(printIds(selected, selected.players.A.hand)).toContain("cn:9100");
      expect(selected.players.A.deckEpoch).toBeGreaterThan(epoch);
    }
  },
);
test("GC-001824 cannot be played with no effective Psychic Energy", () => {
  const s = attach(opening(seeded(formal(["cn:209", "cn:5225", "cn:1"]))), "cn:1");
  rejected(s, trainerAction(s, "cn:5225"));
});
function healReady(two: boolean) {
  const c = formal(
    ["cn:31030", "cn:5225", "cn:5", "cn:5", "cn:30016"],
    ["cn:31030"],
    [
      { kind: "select_target", side: "self", zone: "active" },
      { kind: "place_counter", count: 10 },
    ],
  );
  let s = attach(opening(seeded(c)), "cn:5");
  if (two) s = attach(cycle(s), "cn:5");
  s = pickTarget(checked(use(s)));
  expect(active(s).damageCounters).toBe(10);
  return s;
}
test.each([false, true])(
  "GC-001824 heals then discards exactly one effective Psychic attachment; multiple=%s",
  (two) => {
    let s = checked(use(healReady(two), "cn:5225"));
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
    expect(printIds(s, s.players.A.discard)).toContain("cn:5");
  },
);
test.each([false, true])(
  "GC-001829 pays 2, privately inspects rival, optionally chooses trainer=%s",
  (hasTrainer) => {
    const c = formal(
      ["cn:209", "cn:5231", "cn:1", "cn:1"],
      hasTrainer ? ["cn:31030", "cn:31031"] : ["cn:31030"],
    );
    let s = cycle(opening(seeded(c)));
    const hand = s.players.B.hand.slice();
    const topDeck = s.players.B.deck.slice();
    const epoch = s.players.B.epoch;
    s = checked(use(s, "cn:5231"));
    expect(currentPrompt(s)).toMatchObject({ kind: "select_cards", exact: 2 });
    s = select(s, ...currentPrompt(s).options.slice(0, 2).map(String));
    expect(currentPrompt(s).candidates?.map((c) => c.print)).toEqual(printIds(s, hand));
    expect(currentPrompt(s).options).toHaveLength(hasTrainer ? 1 : 0);
    // A non-empty hand with no eligible Trainer must still be inspectable and confirmable.
    const required = hasTrainer ? 1 : 0;
    expect(currentPrompt(s)).toMatchObject({ min: required, max: required, exact: required });
    assertPrivatePrompt(s);
    s = select(s, ...(hasTrainer ? [candidate(s, "cn:31031")] : []));
    onlyActorInspected(s);
    if (hasTrainer) {
      expect(s.players.B.hand).toHaveLength(hand.length - 1);
      expect(printIds(s, s.players.B.deck)).toEqual([...printIds(s, topDeck), "cn:31031"]);
      expect(s.players.B.epoch).toBeGreaterThan(epoch);
    } else expect(s.players.B.hand).toEqual(hand);
  },
);
test("GC-001829 rejects empty opponent hand or insufficient payment", () => {
  const c = formal(
    ["cn:209", "cn:5231"],
    ["cn:31030", "cn:30016"],
    [{ kind: "move_hand", destination: "discard", count: "all" }],
  );
  let s = pass(opening(seeded(c)));
  s = checked(use(s));
  s = pass(s);
  rejected(s, trainerAction(s, "cn:5231"));

  const paid = formal(
    ["cn:209", "cn:5231", "cn:209", "cn:209", "cn:209", "cn:9100", "cn:9100"],
    ["cn:31030"],
  );
  let ready = opening(seeded(paid), [2, 3, 4, 5, 6]);
  // The first player still cannot play a Supporter before the first turn is complete;
  // consume all but one otherwise payable card using a legal attachment on each own turn.
  ready = attach(ready, "cn:1");
  ready = attach(cycle(ready), "cn:1");
  expect(ready.players.A.hand).toEqual([ready.players.A.hand[0]]);
  expect(ready.players.A.hand.map((x) => ready.instances[x]!.printId)).toEqual(["cn:5231"]);
  rejected(ready, trainerAction(ready, "cn:5231"));
});

test("GC-001824 rejects a special Psychic provider once its effect is suppressed", () => {
  const c = formal(["cn:209", "cn:5225", "cn:30001", "cn:9632"]);
  const e = lookup(c.content, "cn:30001");
  if (e.category !== "energy") throw Error("fixture");
  e.energyProfile = { units: [[5]] };
  let s = checked(attach(opening(seeded(c)), "cn:30001"));
  expect(legalTrainer(s, "cn:5225")).toBe(true);
  s = checked(stadium(s, "cn:9632"));
  rejected(s, trainerAction(s, "cn:5225"));
});
test("GC-001829 paired hidden Trainer variants are indistinguishable to public audiences", () => {
  const prompt = (print: string) => {
    const s = checked(
      use(
        cycle(opening(seeded(formal(["cn:209", "cn:5231", "cn:1", "cn:1"], ["cn:31030", print])))),
        "cn:5231",
      ),
    );
    return select(s, ...currentPrompt(s).options.slice(0, 2).map(String));
  };
  const a = prompt("cn:31031"),
    b = prompt("cn:31004");
  const doneA = select(a, candidate(a, "cn:31031")),
    doneB = select(b, candidate(b, "cn:31004"));
  for (const role of ["spectator", "public_replay"] as const) {
    expect(readFormal(a, { role })).toEqual(readFormal(b, { role }));
    expect(readFormal(doneA, { role })).toEqual(readFormal(doneB, { role }));
  }
});
