import { expect, test } from "vitest";
import { actions } from "./scenarios.js";
import {
  activate,
  attach,
  neutralDefender,
  assertPrivatePrompt,
  checked,
  choose,
  currentPrompt,
  decisionRejected,
  formal,
  opening,
  printIds,
  rejected,
  readFormal,
  seeded,
  cycle,
  evolve,
  pass,
  use,
} from "./m52c2-fixture.js";
import { active, attack, answer } from "./scenarios.js";

function radarReady(remaining: number, alternate = false) {
  const c = formal(
    ["cn:5186", "cn:5187", "cn:5188"],
    ["cn:31030", "cn:30016"],
    [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 45 - remaining } }],
  );
  c.decks.B.splice(57, 3, ...(alternate ? ["cn:4", "cn:3", "cn:2"] : ["cn:2", "cn:3", "cn:4"]));
  let s = opening(seeded(c));
  s = evolve(cycle(s), "cn:5187");
  s = pass(s);
  s = use(s);
  s = evolve(pass(s), "cn:5188");
  expect(s.players.B.deck).toHaveLength(remaining);
  return checked(s);
}
const radar = { kind: "ability", target: 0, slot: "F0453" } as const;
test.each([1, 3])(
  "GC-001264 privately reorders %i cards, reject non-permutation and restore",
  (remaining) => {
    const ready = radarReady(remaining);
    const deck = ready.players.B.deck.slice();
    const s = activate(ready, radar.slot);
    expect(currentPrompt(s)).toMatchObject({
      kind: "choose_order",
      reason: "reorder_top",
      zone: "deck",
      targetSeat: "B",
      max: remaining,
    });
    expect(currentPrompt(s).candidates?.map((c) => c.print)).toEqual(printIds(s, deck));
    assertPrivatePrompt(s);
    decisionRejected(s, { kind: "choose_order", order: [] });
    decisionRejected(s, {
      kind: "choose_order",
      order: Array.from({ length: remaining }, () => remaining),
    });
    const order = Array.from({ length: remaining }, (_, i) => remaining - 1 - i);
    const done = checked(answer(s, { kind: "choose_order", order }));
    expect(done.players.B.deck).toEqual(deck.reverse());
    expect(actions(done)).not.toContainEqual(radar);
  },
);
test("GC-001264 uses opponent deck nonempty, rejects empty even with own deck nonempty", () => {
  const s = radarReady(0);
  expect(s.players.A.deck.length).toBeGreaterThan(0);
  rejected(s, radar);
});
test("GC-001264 reorder hidden variants have identical unprivileged views at both decision and settlement", () => {
  const a = activate(radarReady(3), radar.slot);
  const b = activate(radarReady(3, true), radar.slot);
  const compare = (x: typeof a, y: typeof a) => {
    for (const o of [
      { role: "player", seat: "B" },
      { role: "spectator" },
      { role: "public_replay" },
    ] as const)
      expect(readFormal(x, o)).toEqual(readFormal(y, o));
  };
  compare(a, b);
  compare(
    checked(answer(a, { kind: "choose_order", order: [2, 0, 1] })),
    checked(answer(b, { kind: "choose_order", order: [2, 0, 1] })),
  );
});

function prizeReady(empty: boolean, alternate = false) {
  const c = formal(
    ["cn:5193", "cn:5194"],
    ["cn:31030", "cn:30016"],
    [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 60 } }],
  );
  c.decks.B[7] = alternate ? "cn:2" : "cn:3";
  c.decks.B[14] = alternate ? "cn:4" : "cn:5";
  let s = pass(opening(seeded(c)));
  if (empty) s = use(s);
  return checked(evolve(pass(s), "cn:5194"));
}
const swap = { kind: "ability", target: 0, slot: "F0271" } as const;
test("GC-001311 swaps one opponent face-down Prize with deck top, remains face-down and never publishes prints", () => {
  const ready = prizeReady(false);
  const a = activate(ready, swap.slot);
  expect(currentPrompt(a)).toMatchObject({
    kind: "choose_option",
    reason: "swap_opponent_prize_deck_top",
    targetSeat: "B",
    options: [0, 1, 2, 3, 4, 5],
  });
  expect(currentPrompt(a).candidates).toBeUndefined();
  expect(readFormal(a, { role: "player", seat: "A" })).toMatchObject({
    promptMeta: { prizeAction: "swap_deck_top" },
  });
  assertPrivatePrompt(a);
  const before = ready.players.B;
  const done = choose(a, 0);
  expect(done.players.B.prizes[0]!.card).toBe(before.deck[0]);
  expect(done.players.B.prizes[0]!.faceUp).toBeFalsy();
  expect(done.players.B.deck).toEqual([before.prizes[0]!.card, ...before.deck.slice(1)]);
  expect(done.players.B.prizes.slice(1)).toEqual(before.prizes.slice(1));
  expect(done.players.B.deckEpoch).toBeGreaterThan(before.deckEpoch);
  expect(actions(done)).not.toContainEqual(swap);
  const b = activate(prizeReady(false, true), swap.slot);
  const other = choose(b, 0);
  for (const observer of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readFormal(a, observer)).toEqual(readFormal(b, observer));
    expect(readFormal(done, observer)).toEqual(readFormal(other, observer));
  }
});
test("GC-001311 rejects ability with opponent deck empty", () => {
  rejected(prizeReady(true), swap);
});

test.each([1, 6])("GC-001311 cannot select any of %i face-up rival Prizes", (n) => {
  const c = formal(
    ["cn:5193", "cn:5194"],
    ["cn:31030", "cn:30016"],
    Array.from({ length: n }, () => ({
      kind: "behavior" as const,
      id: "resource.reveal_prize",
      params: { attribute: 1 },
    })),
  );
  let s = checked(use(pass(opening(seeded(c)))));
  for (let i = 0; i < n; i++) s = choose(s, i);
  s = checked(evolve(pass(s), "cn:5194"));
  expect(s.players.B.prizes.filter((x) => x.faceUp)).toHaveLength(n);
  if (n === 6) rejected(s, swap);
  else {
    s = activate(s, swap.slot);
    expect(currentPrompt(s).options).toEqual([1, 2, 3, 4, 5]);
    decisionRejected(s, { kind: "choose_option", option: 0 });
  }
});

test("GC-001264 printed Brainwave damage scales with attached Psychic units", () => {
  const c = neutralDefender(formal(["cn:5186", "cn:5187", "cn:5188", "cn:1", "cn:5", "cn:5"]));
  let s = attach(opening(seeded(c)), "cn:1");
  s = attach(evolve(cycle(s), "cn:5187"), "cn:5");
  s = attach(evolve(cycle(s), "cn:5188"), "cn:5");
  s = checked(attack(s, "E2678"));
  expect(active(s, "B").damageCounters).toBe(15);
});
