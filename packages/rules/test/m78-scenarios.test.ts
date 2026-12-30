import { expect, test } from "vitest";
import { Energy, readMatch, pokemon, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  testGame,
  dummy,
  check,
  hit,
  pass,
  source,
  attach,
  pick,
  prompt,
  host,
  cardIndex,
  G,
  F,
  L,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const fire = source("GC-001785"),
  water = source("GC-001786"),
  psychic = source("GC-001788"),
  dark = source("GC-001790");
const bench = (c: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, c)) }),
});
const evolve = (c: CardDefinition, target = 0, candy?: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({
    kind: "evolve",
    card: h(cardIndex(g, c)),
    target,
    ...(candy ? { candy: h(cardIndex(g, candy)) } : {}),
  }),
});
test.each([
  ["GC-000570", "GC-000573", "GC-000575"],
  ["GC-001049", "GC-001053", "GC-000418"],
  ["GC-000139", "GC-000142", "GC-000143"],
])("full chain and Candy from %s reach only the matching second stage", (baseId, midId, endId) => {
  const a = source(baseId),
    b = source(midId),
    c = source(endId),
    candy = source("GC-001865");
  const g = testGame(
    [a, b, c],
    [
      pass,
      pass,
      evolve(b),
      check((_, g) => expect(g.actions().some((a) => a.kind === "evolve")).toBe(false)),
      pass,
      pass,
      evolve(c),
    ],
  );
  expect(g.s.players.A.active!.layers).toHaveLength(3);
  const fast = testGame(
    [a, c, candy, dummy],
    [
      pass,
      pass,
      check((_, g) =>
        expect(
          g
            .actions()
            .filter((a) => a.kind === "evolve")
            .map((a) => a.target),
        ).toEqual([0]),
      ),
      evolve(c, 0, candy),
    ],
    { bench: { A: [3] } },
  );
  expect(fast.s.players.A.active!.layers).toHaveLength(2);
  expect(fast.s.players.A.discard).toContain("A:2");
});
test("Kingambit can pay the first attack on the turn of evolution, then the second", () => {
  const end = source("GC-000418"),
    candy = source("GC-001865");
  const g = testGame(
    [source("GC-001049"), end, candy, dark, G],
    [attach(dark), pass, pass, evolve(end, 0, candy), hit("D1720"), pass, attach(G), hit("D1721")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(14);
});
test("Ancient Dome Fossil is an Item in the hand, a Basic in play and a genuine Kabuto predecessor", () => {
  const fossil = source("GC-001426"),
    kabuto = source("GC-000504");
  const g = testGame(
    [dummy, fossil, kabuto],
    [
      bench(fossil),
      check((s, g) => {
        expect(pokemon(s, s.players.A.bench[0]!).name).toBe(fossil.name);
        expect(g.actions()).toContainEqual({ kind: "discard_self", target: 1 });
        expect(g.actions().some((a) => a.kind === "evolve")).toBe(false);
      }),
      pass,
      pass,
      evolve(kabuto, 1),
      check((_, g) => expect(g.actions()).not.toContainEqual({ kind: "discard_self", target: 1 })),
    ],
  );
  expect(g.s.players.A.bench[0]!.layers.map((x) => x.card)).toEqual(["A:1", "A:2"]);
  const removed = testGame(
    [dummy, fossil],
    [bench(fossil), { act: { kind: "discard_self", target: 1 } }],
  );
  expect(removed.s.players.A.discard).toEqual(["A:1"]);
});
test.each([true, false])(
  "the fossil's intrinsic restrictions survive ability suppression=%s",
  (muted) => {
    const fossil = source("GC-001426"),
      stadium = source("GC-001704");
    const foe = basic("heavy", {
      attacks: [
        {
          id: "hit",
          name: "hit",
          damage: 40,
          cost: [],
          a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
        },
      ],
    });
    const g = testGame(
      [basic("pivot", { retreat: 0 }), fossil, stadium],
      [
        bench(fossil),
        { act: { kind: "retreat", bench: 0, discard: [] } },
        ...(muted
          ? [
              {
                handAct: (h, g) => ({ kind: "stadium" as const, card: h(cardIndex(g, stadium)) }),
              } satisfies ScenarioStep,
            ]
          : []),
        pass,
        hit("hit"),
      ],
      { B: [foe] },
    );
    expect(g.s.players.A.active!.conditions.poison).toBeNull();
    expect(g.actions().some((a) => a.kind === "retreat")).toBe(false);
    expect(g.s.players.A.active!.damageCounters).toBe(muted ? 4 : 1);
  },
);
test.each([true, false])(
  "coin bonus and failure keep their distinct base damage, heads=%s",
  (heads) => {
    const bonus = testGame([source("GC-001248"), G], [attach(G), hit("E0495")], { tape: [heads] });
    expect(bonus.s.players.B.active!.damageCounters).toBe(heads ? 2 : 1);
    for (const [id, move, energy, n] of [
      ["GC-000790", "E0793", L, 3],
      ["GC-001045", "E0865", G, 6],
    ] as const) {
      const g = testGame(
        [source(id), energy, energy],
        [attach(energy), pass, pass, attach(energy), hit(move)],
        { tape: [heads] },
      );
      expect(g.s.players.B.active!.damageCounters).toBe(heads ? n : 0);
    }
  },
);
test("three coin products use only heads; fixed recoil uses the user", () => {
  const coin = testGame([source("GC-000566"), psychic], [attach(psychic), hit("E0044")], {
    tape: [true, false, true],
  });
  expect(coin.s.players.B.active!.damageCounters).toBe(2);
  const recoil = testGame([source("GC-001300"), F], [attach(F), hit("E0110")]);
  expect(recoil.s.players.A.active!.damageCounters).toBe(1);
  expect(recoil.s.players.B.active!.damageCounters).toBe(3);
});
test.each([
  ["GC-000014", "E0195", dark, "poison", 1],
  ["GC-000725", "E0004", fire, "burn", 2],
  ["GC-001316", "E0009", water, "sleep", 1],
  ["GC-000736", "E2991", G, "confusion", 1],
] as const)(
  "status attack on %s keeps its printed damage and checkup effect",
  (id, attack, energy, kind, counters) => {
    const g = testGame([source(id), energy], [attach(energy), hit(attack)], { tape: [false] });
    const e = g.s.players.B.active!;
    expect(e.damageCounters).toBe(counters);
    if (kind === "burn" || kind === "poison") expect(e.conditions[kind]).toBeTruthy();
    else expect(e.conditions.exclusive?.kind).toBe(kind);
  },
);
test("the sole bench attack selects a real bench target and ignores weakness and resistance", () => {
  const b = basic("weak", { weakness: { attribute: Energy.Fire, factor: 2 } });
  const g = testGame(
    [source("GC-001217"), fire, G],
    [attach(fire), pass, pass, attach(G), hit("E1747"), host()],
    { B: [dummy, b], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(4);
});
test("draw and opponent mill each touch exactly the source amount", () => {
  const draw = testGame([source("GC-000630"), G], [attach(G), hit("E0011")]);
  expect(draw.s.players.A.hand.slice(-2)).toEqual(["A:14", "A:15"]);
  const mill = testGame([source("GC-001064"), dark], [attach(dark), hit("E2774")]);
  expect(mill.s.players.B.discard).toEqual(["B:13"]);
});
test.each([0, 2])(
  "private basic energy search takes %i and shuffles only the remaining deck",
  (n) => {
    const g = testGame(
      [source("GC-001221"), water],
      [
        attach(water),
        hit("E1146"),
        check((s, g) => {
          expect(g.prompt("A")).toMatchObject({ min: 0, max: 3, allowZero: true });
          for (const o of observers.slice(1))
            expect(readMatch(s, o, g.scripts)).toMatchObject({ prompt: null, viewing: null });
        }),
        pick(n),
      ],
      { tape: [order(46 - n)] },
    );
    expect(g.s.players.A.deck).toHaveLength(46 - n);
    expect(g.s.players.A.hand).toHaveLength(6 + n);
  },
);
test.each(["GC-001172", "GC-000042", "GC-000624"])(
  "bench search of %s respects names and actual space",
  (id) => {
    const c = source(id),
      move = id === "GC-001172" ? "E2630" : "E0001";
    const g = testGame(
      [c, G, ...Array<CardDefinition>(12).fill(G), dummy, c],
      [
        attach(G),
        hit(move),
        check((_, g) => expect(g.prompt("A").options).toHaveLength(id === "GC-001172" ? 1 : 2)),
        pick(1),
      ],
      { tape: [order(45)] },
    );
    expect(g.s.players.A.bench[0]?.layers[0]?.card).toBe(id === "GC-001172" ? "A:15" : "A:14");
  },
);
test("Bellsprout keeps the rival from retreating for one turn", () => {
  const b = basic("pivot", { retreat: 0 });
  const g = testGame(
    [source("GC-000150"), G, G],
    [
      attach(G),
      pass,
      pass,
      attach(G),
      hit("E2173"),
      check((_, g) => expect(g.actions().some((a) => a.kind === "retreat")).toBe(false)),
      pass,
      pass,
    ],
    { B: [b, dummy], bench: { B: [1] } },
  );
  expect(g.actions().some((a) => a.kind === "retreat")).toBe(true);
});
test.each(["GC-000668", "GC-000179"])(
  "the next opposing attack alone receives the modifier from %s",
  (id) => {
    const foe = basic("attack", { attacks: [{ id: "hit", name: "hit", damage: 40, cost: [] }] });
    const g = testGame(
      [source(id), G],
      [attach(G), hit(id === "GC-000179" ? "E1660" : "E2532"), hit("hit")],
      { B: [foe] },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(id === "GC-000179" ? 2 : 1);
  },
);
test("Karrablast lets the opponent choose the replacement after the hit", () => {
  const g = testGame(
    [source("GC-000989"), G],
    [
      attach(G),
      hit("E0458"),
      prompt((p) => ({ kind: "select_target", target: String(p.options[1]) }), "B"),
    ],
    { B: [dummy, dummy, dummy], bench: { B: [1, 2] } },
  );
  expect(g.s.players.B.active!.layers[0]!.card).toBe("B:2");
  expect(g.s.players.B.bench.some((e) => e.damageCounters === 1)).toBe(true);
});
test.each([true, false])("Tympole discards an opposing Energy only on heads=%s", (heads) => {
  const g = testGame(
    [source("GC-000917"), water],
    [attach(water), pass, attach(G), pass, hit("E2723"), ...(heads ? [pick()] : [])],
    { B: [dummy, G], tape: [heads] },
  );
  expect(g.s.players.B.discard).toHaveLength(Number(heads));
});
test("Marnie's Scraggy discards one attached card even when that card provides multiple units", () => {
  const energy = source("GC-001707");
  const g = testGame(
    [source("GC-000121"), dark, dark, G],
    [
      attach(dark),
      pass,
      attach(energy),
      pass,
      attach(dark),
      pass,
      pass,
      attach(G),
      hit("E1718"),
      pick(),
    ],
    { B: [basic("火箭队的测试"), energy] },
  );
  expect(g.s.players.B.discard).toEqual(["B:1"]);
});
