import { expect, test } from "vitest";
import { readMatch } from "@open-poke-dojo/engine";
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
  rules,
  seeded,
  cycle,
  evolve,
  pass,
  use,
} from "./m52c2-fixture.js";
import { active, attack, answer } from "./scenarios.js";

function radarReady(remaining: number, alternate = false) {
  const c = formal(
    [5186, 5187, 5188],
    [31030, 30016],
    [{ kind: "discard_top", side: "self", count: 45 - remaining }],
  );
  c.decks.B.splice(57, 3, ...(alternate ? [4, 3, 2] : [2, 3, 4]));
  let s = opening(seeded(c));
  s = evolve(cycle(s), 5187);
  s = pass(s);
  s = use(s);
  s = evolve(pass(s), 5188);
  expect(s.players.B.deck).toHaveLength(remaining);
  return checked(s);
}
const radar = { kind: "ability", target: 0, slot: "F0453" } as const;
test.each([1, 3])(
  "P826 privately reorders %i cards, reject non-permutation and restore",
  (remaining) =>
    rules(() => {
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
    }),
);
test("P826 uses opponent deck nonempty, rejects empty even with own deck nonempty", () =>
  rules(() => {
    const s = radarReady(0);
    expect(s.players.A.deck.length).toBeGreaterThan(0);
    rejected(s, radar);
  }));
test("P826 reorder hidden variants have identical unprivileged views at both decision and settlement", () =>
  rules(() => {
    const a = activate(radarReady(3), radar.slot);
    const b = activate(radarReady(3, true), radar.slot);
    const compare = (x: typeof a, y: typeof a) => {
      for (const o of [
        { role: "player", seat: "B" },
        { role: "spectator" },
        { role: "public_replay" },
      ] as const)
        expect(readMatch(x, o)).toEqual(readMatch(y, o));
    };
    compare(a, b);
    compare(
      checked(answer(a, { kind: "choose_order", order: [2, 0, 1] })),
      checked(answer(b, { kind: "choose_order", order: [2, 0, 1] })),
    );
  }));

function prizeReady(empty: boolean, alternate = false) {
  const c = formal(
    [5193, 5194],
    [31030, 30016],
    [{ kind: "discard_top", side: "self", count: 60 }],
  );
  c.decks.B[7] = alternate ? 2 : 3;
  c.decks.B[14] = alternate ? 4 : 5;
  let s = pass(opening(seeded(c)));
  if (empty) s = use(s);
  return checked(evolve(pass(s), 5194));
}
const swap = { kind: "ability", target: 0, slot: "F0271" } as const;
test("P866 swaps one opponent face-down Prize with deck top, remains face-down and never publishes prints", () =>
  rules(() => {
    const ready = prizeReady(false);
    const a = activate(ready, swap.slot);
    expect(currentPrompt(a)).toMatchObject({
      kind: "choose_option",
      reason: "swap_opponent_prize_deck_top",
      targetSeat: "B",
      options: [0, 1, 2, 3, 4, 5],
    });
    expect(currentPrompt(a).candidates).toBeUndefined();
    expect(readMatch(a, { role: "player", seat: "A" })).toMatchObject({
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
      expect(readMatch(a, observer)).toEqual(readMatch(b, observer));
      expect(readMatch(done, observer)).toEqual(readMatch(other, observer));
    }
  }));
test("P866 rejects ability with opponent deck empty", () =>
  rules(() => {
    rejected(prizeReady(true), swap);
  }));

test.each([1, 6])("P866 cannot select any of %i face-up rival Prizes", (n) =>
  rules(() => {
    const c = formal(
      [5193, 5194],
      [31030, 30016],
      Array.from({ length: n }, () => ({
        kind: "select_attack_resource" as const,
        mode: "reveal_prize" as const,
        attribute: 1,
      })),
    );
    let s = checked(use(pass(opening(seeded(c)))));
    for (let i = 0; i < n; i++) s = choose(s, i);
    s = checked(evolve(pass(s), 5194));
    expect(s.players.B.prizes.filter((x) => x.faceUp)).toHaveLength(n);
    if (n === 6) rejected(s, swap);
    else {
      s = activate(s, swap.slot);
      expect(currentPrompt(s).options).toEqual([1, 2, 3, 4, 5]);
      decisionRejected(s, { kind: "choose_option", option: 0 });
    }
  }),
);

test("P826 printed Brainwave damage scales with attached Psychic units", () =>
  rules(() => {
    const c = neutralDefender(formal([5186, 5187, 5188, 1, 5, 5]));
    let s = attach(opening(seeded(c)), 1);
    s = attach(evolve(cycle(s), 5187), 5);
    s = attach(evolve(cycle(s), 5188), 5);
    s = checked(attack(s, "E2678"));
    expect(active(s, "B").damageCounters).toBe(15);
  }));
