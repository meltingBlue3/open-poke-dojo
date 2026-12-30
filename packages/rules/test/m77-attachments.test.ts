import { expect, it } from "vitest";
import {
  scriptId,
  readMatch,
  queryEffectiveMaxHP,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, observers, order } from "./duel.js";
import {
  testGame,
  source,
  check,
  dummy,
  attach,
  G,
  pass,
  play,
  pay,
  prompt,
  pick,
  hit,
  opt,
  cardIndex,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const booster = source("GC-001497"),
  mist = source("GC-001542"),
  legacy = source("GC-001595"),
  rocket = source("GC-001707");
const punch = source("GC-001439"),
  duster = source("GC-001455"),
  food = source("GC-001399"),
  glass = source("GC-001579");
const tool = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, c)), target }),
});
const field = (c: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, c)) }),
});
const mute = source("GC-001592"),
  snow = source("GC-001448");
const status: CardDefinition = {
  ...identity("conditions"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [
    { kind: "condition", side: "self", spec: { kind: "poison" } },
    { kind: "condition", side: "self", spec: { kind: "burn" } },
    { kind: "condition", side: "self", spec: { kind: "confusion" } },
  ],
};
const ancient = basic("ancient", { ruleTags: ["ancient"] });
const verify = (hp: number, clear: boolean) =>
  check((s, g) => {
    const target = s.players.A.active!;
    expect(queryEffectiveMaxHP(rulesPosition(s, g.scripts), target)).toBe(hp);
    expect(Object.values(target.conditions).map((c) => c === null)).toEqual([clear, clear, clear]);
  });
it("Ancient Booster clears existing conditions, raises HP and prevents reapplication only on Ancient", () => {
  testGame(
    [ancient, booster, status, status],
    [
      play(status),
      verify(100, false),
      tool(booster),
      verify(160, true),
      play(status),
      verify(160, true),
    ],
  );
  testGame(
    [basic("future", { ruleTags: ["future"] }), booster, status],
    [play(status), tool(booster), verify(100, false)],
  );
});
it("restoring a suppressed Ancient Booster cures conditions acquired while inactive", () => {
  testGame(
    [ancient, booster, status, snow],
    [
      tool(booster),
      pass,
      field(mute),
      pass,
      play(status),
      verify(100, false),
      field(snow),
      verify(160, true),
    ],
    { B: [dummy, mute] },
  );
});
const disable: CardDefinition = {
  ...identity("mute energy"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
  stadiumRule: "suppress_energy",
};
const confuse = basic("confuse", {
  attacks: [
    {
      id: "hit",
      name: "hit",
      cost: [],
      damage: 20,
      a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion" } }],
    },
  ],
});
it.each([true, false])(
  "Mist Energy gates the opposing attack effect but not the hit, suppressed=%s",
  (suppressed) => {
    const g = testGame(
      [dummy, mist],
      [attach(mist), pass, ...(suppressed ? [field(disable)] : []), hit("hit")],
      { B: [confuse, disable] },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(2);
    expect(g.s.players.A.active!.conditions.exclusive?.kind).toBe(
      suppressed ? "confusion" : undefined,
    );
  },
);
it("Mist Energy does not remove existing effects or stop the owner's trainer", () => {
  testGame([dummy, mist, status], [play(status), attach(mist), verify(600, false)]);
  testGame([dummy, mist, status], [attach(mist), play(status), verify(600, false)]);
});
const weak = basic("weak", { hp: 10 });
it("Legacy Energy pays once per player across two different hosts", () => {
  const recycle: CardDefinition = {
    ...identity("recover discarded Energy"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "recover_discard", filters: ["energy"], max: 1, destination: "hand" }],
  };
  const g = testGame(
    [weak, weak, dummy, legacy, recycle],
    [
      attach(legacy),
      pass,
      hit("hit"),
      { decide: ["A", { kind: "promote", bench: 0 }] },
      play(recycle),
      pick(),
      attach(legacy),
      pass,
      hit("hit"),
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.events.filter((e) => e.type === "knockout").map((e) => e.prizes)).toEqual([0, 1]);
  expect(g.s.players.A.knockoutEffectsUsed).toEqual([scriptId(legacy.script)]);
});
it.each([true, false])(
  "Legacy Energy reduces a multi-prize award by exactly one when effective, suppressed=%s",
  (suppressed) => {
    const v = basic("weak ex", { hp: 10, ruleTags: ["ex"], prizes: 2 });
    const g = testGame(
      [v, dummy, legacy],
      [attach(legacy), pass, ...(suppressed ? [field(disable)] : []), hit("hit")],
      { bench: { A: [1] }, B: [dummy, disable] },
    );
    expect(g.s.pendingPrizes).toHaveLength(suppressed ? 2 : 1);
    expect(g.s.players.A.knockoutEffectsUsed ?? []).toHaveLength(suppressed ? 0 : 1);
  },
);
it.each(
  (
    [
      [5, 5],
      [7, 7],
      [5, 7],
      [7, 5],
      [11, 11],
      [5, 7, 11],
      [3, 7],
    ] as (5 | 7 | 11 | 3)[][]
  ).map((cost) => ({ cost })),
)("Rocket Energy pays only two Psychic or Darkness units for $cost", ({ cost }) => {
  const c = basic("火箭队的测试", { attacks: [{ id: "hit", name: "hit", damage: 10, cost }] });
  const g = testGame(
    [c, rocket, dummy],
    [
      check((_, g) => {
        const ref = g.hand(cardIndex(g, rocket));
        expect(g.actions().filter((a) => a.kind === "attach" && a.card === ref)).toEqual([
          { kind: "attach", card: ref, target: 0 },
        ]);
      }),
      attach(rocket),
      pass,
      pass,
    ],
    { bench: { A: [2] } },
  );
  expect(g.actions().some((a) => a.kind === "attack")).toBe(cost.length <= 2 && !cost.includes(3));
});
it("Rocket Energy falls off immediately when the current form loses the team name", () => {
  const r = source("GC-000009"),
    next = basic("new form", { basic: false, stage: "stage1", evolvesFrom: r.name });
  const g = testGame(
    [r, rocket, next],
    [
      attach(rocket),
      pass,
      pass,
      { handAct: (h, g) => ({ kind: "evolve", card: h(cardIndex(g, next)), target: 0 }) },
    ],
  );
  expect(g.s.players.A.discard).toContain("A:1");
});
it("Vengeful Punch follows the actual attacker after a switch, not the replacement", () => {
  const user = basic("hit and run", {
    attacks: [
      {
        id: "hit",
        name: "hit",
        cost: [],
        damage: 10,
        a5Effect: [{ kind: "switch_active", side: "self", target: "active" }],
      },
    ],
  });
  const g = testGame(
    [weak, dummy, punch],
    [
      tool(punch),
      pass,
      hit("hit"),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
    ],
    { B: [user, dummy], bench: { A: [1], B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(4);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.pendingPrizes).toHaveLength(1);
});
it("a retaliatory knockout awards both sides their prize", () => {
  const g = testGame([weak, dummy, punch], [tool(punch), pass, hit("hit")], {
    B: [weak, dummy],
    bench: { A: [1], B: [1] },
  });
  expect(
    g.s.events
      .filter((e) => e.type === "knockout")
      .map((e) => e.seat)
      .sort(),
  ).toEqual(["A", "B"]);
  expect(g.s.pendingPrizes.map((x) => x.seat).sort()).toEqual(["A", "B"]);
});
it("Cursed Duster offers only backs to the victim and discards one opaque selection before prizes", () => {
  const g = testGame(
    [weak, dummy, duster],
    [
      tool(duster),
      pass,
      hit("hit"),
      check((s, g) => {
        expect(g.prompt("A")).toMatchObject({ kind: "choose_option", options: order(7) });
        expect(g.prompt("A").candidates).toBeUndefined();
        for (const o of observers.slice(1))
          expect(readMatch(s, o, g.scripts)).toMatchObject({ prompt: null, viewing: null });
        expect(s.pendingPrizes).toHaveLength(0);
      }),
      opt(0),
    ],
    { bench: { A: [1] }, tape: [order(7).reverse()] },
  );
  expect(g.s.players.B.discard).toEqual(["B:13"]);
  expect(g.s.events.some((e) => e.type === "cardsInspected")).toBe(false);
  expect(g.s.pendingPrizes).toHaveLength(1);
});
it("Cursed Duster resolves without a decision on an empty hand", () => {
  const empty: CardDefinition = {
    ...identity("empty hand"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "move_hand", destination: "discard", count: "all" }],
  };
  const g = testGame([weak, dummy, duster], [tool(duster), pass, play(empty), hit("hit")], {
    bench: { A: [1] },
    B: [dummy, empty],
  });
  expect(g.s.players.B.hand).toHaveLength(0);
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.random.records.some((r) => r.purpose === "blind-hand-choice")).toBe(false);
});
it.each(["GC-001439", "GC-001455", "GC-001595"])(
  "%s does not activate on non-lethal damage followed by a knockout from poison",
  (gid) => {
    const c = source(gid),
      v = basic("poison victim", { hp: 20 });
    const b = basic("poison hit", {
      attacks: [
        {
          id: "hit",
          name: "hit",
          damage: 10,
          cost: [],
          a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
        },
      ],
    });
    const g = testGame(
      [v, dummy, c],
      [c.category === "energy" ? attach(c) : tool(c), pass, hit("hit")],
      { B: [b], bench: { A: [1] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(0);
    expect(g.s.players.B.discard).toHaveLength(0);
    expect(g.s.players.A.knockoutEffectsUsed).toBeUndefined();
    expect(g.prompt("B").kind).toBe("prize");
  },
);
it("Leftovers heals up to 20 at the end of the owner's turn only", () => {
  const b = basic("heavy", { attacks: [{ id: "hit", name: "hit", damage: 30, cost: [] }] });
  const g = testGame(
    [dummy, food],
    [
      tool(food),
      pass,
      hit("hit"),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(3)),
      hit("hit"),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(1)),
      pass,
      pass,
    ],
    { B: [b] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(0);
});
it.each([0, 1])(
  "Powerglass permits %i public basic Energy, skips special Energy and hand triggers",
  (n) => {
    const discard = pay(2);
    const g = testGame(
      [dummy, glass, G, mist, discard, snow],
      [
        field(snow),
        tool(glass),
        play(discard),
        prompt((_, g) => ({
          kind: "select_cards",
          cards: [g.hand(cardIndex(g, G)), g.hand(cardIndex(g, mist))],
        })),
        pass,
        check((s, g) => {
          expect(s.window).toBe("Z");
          expect(g.prompt("A")).toMatchObject({ zone: "discard", min: 0, max: 1, allowZero: true });
          expect(g.prompt("A").options).toHaveLength(1);
        }),
        pick(n),
      ],
    );
    expect(g.s.current).toBe("B");
    expect(g.s.players.A.active!.attachments).toHaveLength(n + 1);
    expect(g.s.players.A.active!.damageCounters).toBe(0);
    expect(g.s.players.A.discard).toContain("A:3");
  },
);
it("Powerglass ignores a benched host, a suppressed tool, and an empty discard", () => {
  const discard = pay(1);
  for (const [target, blocked] of [
    [1, false],
    [0, true],
  ] as const) {
    const g = testGame(
      [dummy, glass, dummy, G, discard, mute],
      [tool(glass, target), ...(blocked ? [field(mute)] : []), play(discard), pick(), pass],
      { bench: { A: [2] } },
    );
    expect(g.s.current).toBe("B");
    expect(g.s.players.A.discard).toHaveLength(2);
  }
  expect(testGame([dummy, glass], [tool(glass), pass]).s.current).toBe("B");
});
