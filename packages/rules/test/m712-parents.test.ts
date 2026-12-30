import { expect, test } from "vitest";
import {
  readMatch,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardScript,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, order, slot } from "./duel.js";
import {
  cardIndex,
  check,
  dummy,
  G,
  hit,
  pass,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";

const lock: AttackSlotDefinition = {
  id: "actual-slot",
  name: "斩落",
  cost: [],
  damage: 20,
  a5Effect: [{ kind: "behavior", id: "std.lock-executed-slot-next-turn" }],
};
const sameName: AttackSlotDefinition = { id: "different-slot", name: "斩落", cost: [], damage: 10 };
const sword = basic("sword", { attacks: [lock, sameName] });
const ready = (attack: string) => ({ kind: "attack", attack });

test("the executed slot alone is locked through the next personal turn", () => {
  testGame(
    [sword],
    [
      hit(lock.id),
      pass,
      check((s, g) => {
        expect(s.modifiers).toContainEqual(
          expect.objectContaining({
            kind: "cannot_attack",
            filter: { attackSlotId: lock.id },
            expires: { seat: "A", turn: 2 },
          }),
        );
        expect(g.actions()).not.toContainEqual(ready(lock.id));
        expect(g.actions()).toContainEqual(ready(sameName.id));
      }),
      pass,
      pass,
      check((_, g) => expect(g.actions()).toContainEqual(ready(lock.id))),
    ],
  );
});
const switching: CardDefinition = {
  ...identity("test switch"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [{ kind: "switch_active", side: "self", target: "active" }],
};
test("bench withdrawal clears the attack effect before the same entity returns", () => {
  testGame(
    [sword, dummy, switching, switching],
    [
      hit(lock.id),
      pass,
      check((_, g) => expect(g.actions()).not.toContainEqual(ready(lock.id))),
      play(switching),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) })),
      play(switching),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) })),
      check((s, g) => {
        expect(s.players.A.active!.layers[0]!.card).toBe("A:0");
        expect(g.actions()).toContainEqual(ready(lock.id));
      }),
    ],
    { bench: { A: [1] } },
  );
});
test("ordinary hand evolution releases the attack-specific self lock", () => {
  const evo = basic("evolved sword", {
    basic: false,
    stage: "stage1",
    evolvesFrom: sword.name,
    attacks: [lock],
  });
  testGame(
    [sword, evo],
    [
      hit(lock.id),
      pass,
      { handAct: (hand, g) => ({ kind: "evolve", target: 0, card: hand(cardIndex(g, evo)) }) },
      check((s, g) => {
        expect(s.modifiers.some((m) => m.filter?.attackSlotId === lock.id)).toBe(false);
        expect(g.actions()).toContainEqual(ready(lock.id));
      }),
    ],
  );
});
test("copied text never seals the declaring copy or another same-name slot", () => {
  const copier = basic("copier", {
    attacks: [
      { id: "copy", name: "复制", cost: [], damage: 0, copy: { from: "opponent" } },
      sameName,
    ],
  });
  testGame(
    [copier],
    [
      hit("copy"),
      { decide: ["A", { kind: "resolve", index: 0 }] },
      pass,
      check((s, g) => {
        expect(s.players.B.active!.damageCounters).toBe(2);
        expect(g.actions()).toContainEqual(ready("copy"));
        expect(g.actions()).toContainEqual(ready(sameName.id));
        expect(s.modifiers.some((m) => m.kind === "cannot_attack")).toBe(false);
      }),
    ],
    { B: [sword] },
  );
});

const hidden = check((s, g) => {
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
const water = source("GC-001786");
const fakeWater: CardDefinition = {
  ...identity("special water"),
  category: "energy",
  basic: false,
  provides: [3],
};
const crab = basic("crab", {
  attacks: [
    {
      id: "charge",
      name: "charge",
      cost: [],
      damage: 0,
      a5Effect: [
        {
          kind: "random_branch",
          heads: [
            { kind: "attach_deck_energy", max: 2, attribute: 3, toSource: true },
            { kind: "shuffle_deck" },
          ],
          tails: [],
        },
      ],
    },
  ],
});
test.each([0, 1, 2])("coin heads attaches up to %i basic water only to its own source", (count) => {
  const g = testGame(
    [crab, dummy, ...Array<CardDefinition>(12).fill(G), water, water, fakeWater],
    [
      hit("charge"),
      hidden,
      prompt((p) => {
        expect(p.min).toBe(0);
        expect(p.options).toHaveLength(2);
        expect(p.max).toBe(2);
        return { kind: "select_cards", cards: p.options.slice(0, count).map(String) };
      }),
    ],
    { bench: { A: [1] }, tape: [true, order(46 - count)] },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(count);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(0);
  expect(g.s.players.A.deckEpoch).toBe(2);
});
test("coin tails neither searches nor shuffles", () => {
  const g = testGame([crab], [hit("charge")], { tape: [false] });
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.deckEpoch).toBe(1);
});
const stadium: CardDefinition = {
  ...identity("stadium"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
};
const supporter: CardDefinition = {
  ...identity("supporter"),
  category: "trainer",
  subtype: "supporter",
  requires: "none",
  effect: [],
};
const searcher = basic("stadium finder", {
  attacks: [
    {
      id: "find",
      name: "find",
      damage: 0,
      cost: [],
      a5Effect: [
        {
          kind: "search_deck",
          max: 1,
          filter: "trainer",
          predicate: { kind: "subtype", value: "stadium" },
          reveal: true,
        },
        { kind: "shuffle_deck" },
      ],
    },
  ],
});
test.each([false, true])("stadium search privately narrows the candidates, found=%s", (found) => {
  const g = testGame(
    [searcher, ...Array<CardDefinition>(13).fill(G), found ? stadium : supporter, switching],
    [
      hit("find"),
      hidden,
      prompt((p) => {
        expect(p.options).toHaveLength(found ? 1 : 0);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
    { tape: [order(found ? 45 : 46)] },
  );
  expect(g.s.players.A.hand.some((card) => String(card) === "A:14")).toBe(found);
  expect(g.s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []))).toEqual(
    found ? ["A:14"] : [],
  );
  expect(g.s.players.A.deckEpoch).toBe(2);
});

const fish = (override?: CardScript) =>
  basic("fish", {
    abilities: override ? [slot(override.id)] : [],
    attacks: [
      {
        id: "jump",
        name: "jump",
        cost: [],
        damage: 10,
        preDamageEffect: [
          { kind: "coins", count: 2 },
          { kind: "behavior", id: "std.two-heads-bonus-count" },
        ],
        preDamageCount: { step: 1, per: 20 },
      },
    ],
  });
test.each([
  [true, true, 3],
  [true, false, 1],
  [false, true, 1],
  [false, false, 1],
] as const)("two-coin all-heads bonus resolves before D1: %s %s", (first, second, counters) => {
  const g = testGame([fish()], [hit("jump")], { tape: [first, second] });
  expect(g.s.players.B.active!.damageCounters).toBe(counters);
});
test("both adopted heads count even when the raw outcomes were tails", () => {
  const flip: CardScript = { id: "test.adopt-heads", wouldFlipCoin: ({ value }) => !value };
  const g = testGame([fish(flip)], [hit("jump")], { tape: [false, false], scripts: [flip] });
  expect(g.s.players.B.active!.damageCounters).toBe(3);
});
