import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { advanceMatch, handRefs, readMatch } from "@open-poke-dojo/engine";
import {
  actions,
  active,
  attach,
  attack,
  evolve,
  hosts,
  invoke,
  pass,
  prints,
  prompt,
  resume,
} from "./batch-fixture.js";
import { answer, input, permutation } from "./match.js";
import { start } from "./m51a-fixture.js";

const darkness = "cn:12657";
const psychic = "cn:12655";
function ready(scarce: boolean, privateCard = psychic) {
  const setup = scarce
    ? ["cn:13100", "cn:13091", "cn:13103", "cn:13094", "cn:13088", "cn:13084", psychic]
    : ["cn:13100", privateCard];
  let s = start(["cn:13106", "cn:13107", darkness, darkness, darkness], {
    B: setup,
    benchB: scarce ? [1, 2, 3, 4, 5] : [],
  });
  s = pass(attach(s, darkness));
  s = pass(scarce ? attach(s, psychic) : s);
  s = pass(attach(evolve(s, "cn:13107"), darkness));
  s = pass(scarce ? attach(s, psychic) : s);
  return attach(s, darkness);
}

test.each([false, true])(
  "Intimidating Fangs: opponent discards min(2, hand); short hand = %s",
  (scarce) => {
    const initial = ready(scarce);
    const before = [...initial.players.B.hand];
    if (scarce) expect(before).toHaveLength(1);
    const s = attack(initial, "E1958");
    expect(active(s, "B").damageCounters).toBe(15);
    const p = prompt(s, "B");
    const count = scarce ? 1 : 2;
    expect(p).toMatchObject({
      seat: "B",
      kind: "select_cards",
      zone: "hand",
      exact: count,
      min: count,
      max: count,
    });
    expect(p.options).toEqual(handRefs(s, "B"));
    const cards = handRefs(s, "B").slice(-count);
    for (const seat of ["A", "B"] as const) {
      const wrong = input(s, seat, {
        type: "decision",
        decision: { kind: "select_cards", cards: seat === "A" ? cards : [] },
      });
      expect(advanceMatch(s, wrong, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
    }
    for (const observer of [
      { role: "player", seat: "A" },
      { role: "spectator" },
      { role: "public_replay" },
    ] as const)
      expect(readMatch(s, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
        prompt: null,
        viewing: null,
        players: { B: { hand: null } },
      });
    const done = answer(resume(s), "B", { kind: "select_cards", cards });
    expect(done).toEqual(answer(s, "B", { kind: "select_cards", cards }));
    expect(done.players.B.discard.slice(-count)).toEqual(before.slice(-count));
    expect(done.players.A.hand).toEqual(initial.players.A.hand);
    expect(done.events.filter((e) => e.type === "cardsDiscarded").at(-1)).toMatchObject({
      seat: "B",
      fromHand: true,
    });
    resume(done);
  },
);

test("Bind prevents the hit active from retreating on its next turn only", () => {
  let s = attack(ready(true), "E2172");
  expect(active(s, "B").damageCounters).toBe(7);
  s = attach(s, psychic);
  expect(actions(s).some((a) => a.kind === "retreat")).toBe(false);
  s = pass(pass(s));
  expect(actions(s).some((a) => a.kind === "retreat")).toBe(true);
  resume(s);
});

test("changing the opponent's unrevealed hand does not identify it to other observers", () => {
  const x = attack(ready(false, "cn:13079"), "E1958");
  const y = attack(ready(false, "cn:13081"), "E1958");
  expect(prints(x, x.players.B.hand)).not.toEqual(prints(y, y.players.B.hand));
  for (const o of [
    { role: "player", seat: "A" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(readMatch(x, o, DEFAULT_RULE_SCRIPTS)).toEqual(readMatch(y, o, DEFAULT_RULE_SCRIPTS));
});

test("Nest Stash remains executable after drawing the last card, then returns the hand before drawing one", () => {
  let s = start(["cn:13114"], { tape: [permutation(53).reverse()] });
  while (s.players.A.deck.length > 0) s = pass(pass(s));
  expect(s.players.A.hand).toHaveLength(53);
  expect(hosts(s, "F0073")).toEqual([0]);
  const hand = [...s.players.A.hand];
  const next = invoke(s, "F0073");
  expect(next.players.A.hand).toEqual([hand.at(-1)]);
  expect(next.players.A.deck).toEqual(hand.reverse().slice(1));
  expect(hosts(next, "F0073")).toEqual([]);
  resume(next);
}, 120_000);
