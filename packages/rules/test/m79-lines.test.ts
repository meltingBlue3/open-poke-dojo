import { expect, test } from "vitest";
import { readMatch, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  pass,
  G,
  L,
  attach,
  hit,
  source,
  dummy,
  testGame,
  host,
  check,
  pick,
  prompt,
  special,
  cardIndex,
  opt,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const water = source("GC-001786"),
  psychic = source("GC-001788");
const bench = (d: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, d)) }),
});
const evolve = (d: CardDefinition, target = 0, candy?: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({
    kind: "evolve",
    target,
    card: h(cardIndex(g, d)),
    ...(candy ? { candy: h(cardIndex(g, candy)) } : {}),
  }),
});
const hidden = check((s, g) => {
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
test.each([0, 1])(
  "a named basic search excludes other trainers and matching evolutions, take %i",
  (n) => {
    const a = [
      source("GC-000076"),
      G,
      ...Array<CardDefinition>(12).fill(G),
      source("GC-000084"),
      source("GC-000085"),
      dummy,
    ];
    const g = testGame(
      a,
      [
        attach(G),
        hit("E1659"),
        hidden,
        check((_, g) => {
          expect(g.prompt("A").options).toHaveLength(1);
          expect(g.prompt("A")).toMatchObject({ min: 0, max: 1 });
        }),
        pick(n),
      ],
      { tape: [order(46 - n)] },
    );
    expect(g.s.players.A.bench.map((b) => b.layers[0]?.card)).toEqual(n ? ["A:14"] : []);
  },
);
test("searching for Items can reveal a fossil and excludes both tools and supporters", () => {
  const a = [
    source("GC-000046"),
    G,
    ...Array<CardDefinition>(12).fill(G),
    source("GC-001618"),
    source("GC-001439"),
    source("GC-001465"),
  ];
  const g = testGame(
    a,
    [
      attach(G),
      hit("E0352"),
      hidden,
      check((_, g) => expect(g.prompt("A").options).toHaveLength(1)),
      pick(),
    ],
    { tape: [order(45)] },
  );
  expect(g.s.players.A.hand).toContain("A:14");
});
test("direct bench placement fills only free slots and still shuffles", () => {
  const a = [
    source("GC-000820"),
    G,
    dummy,
    dummy,
    dummy,
    dummy,
    ...Array<CardDefinition>(8).fill(G),
    basic("extra one"),
    basic("extra two"),
  ];
  const g = testGame(
    a,
    [attach(G), hit("E0052"), hidden, check((_, g) => expect(g.prompt("A").max).toBe(1)), pick()],
    { bench: { A: [2, 3, 4, 5] }, tape: [order(45)] },
  );
  expect(g.s.players.A.bench[4]?.layers[0]?.card).toBe("A:14");
});
test("read-only scouting reveals the full hand privately and exposes no inspect event to observers", () => {
  const g = testGame(
    [source("GC-000898"), G],
    [
      attach(G),
      hit("E0064"),
      hidden,
      prompt((p) => {
        expect(p.candidates).toHaveLength(6);
        expect(p.options).toHaveLength(0);
        return { kind: "select_cards", cards: [] };
      }),
    ],
    { B: [dummy, source("GC-001618"), source("GC-001619")] },
  );
  expect(g.s.players.B.hand).toHaveLength(7);
  for (const o of observers.slice(1)) {
    const v = readMatch(g.s, o, g.scripts);
    if (!("events" in v)) throw Error("missing events");
    expect(v.events.some((e) => e.type === "cardsInspected")).toBe(false);
  }
});
test.each([
  ["GC-001618", "GC-000746"],
  ["GC-001619", "GC-000957"],
])("the printed fossil %s becomes the exact Basic for %s", (parent, child) => {
  const a = source(parent),
    b = source(child);
  const g = testGame([dummy, a, b], [bench(a), pass, pass, evolve(b, 1)]);
  expect(g.s.players.A.bench[0]!.layers.map((x) => x.card)).toEqual(["A:1", "A:2"]);
});
test.each([true, false])(
  "fossil abilities follow stadium suppression=%s without lifting intrinsic limits",
  (mute) => {
    const tower = source("GC-001704"),
      pivot = basic("pivot", { retreat: 0 });
    const expose = (f: CardDefinition): ScenarioStep[] => [
      bench(f),
      { act: { kind: "retreat", bench: 0, discard: [] } },
      ...(mute
        ? [
            {
              handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, tower)) }),
            } satisfies ScenarioStep,
          ]
        : []),
    ];
    const root = source("GC-001618"),
      cover = source("GC-001619");
    const r = testGame([pivot, root, tower], [...expose(root), pass]);
    expect(r.actions().some((a) => a.kind === "attack")).toBe(mute);
    const foe = basic("gust", {
      attacks: [
        {
          id: "hit",
          name: "hit",
          cost: [],
          damage: 10,
          a5Effect: [
            { kind: "switch_active", side: "opponent", target: "active", chooser: "opponent" },
          ],
        },
      ],
    });
    const g = testGame([pivot, cover, tower], [...expose(cover), pass, hit("hit"), host()], {
      B: [foe],
    });
    expect(g.s.players.A.active!.layers[0]!.card).toBe(mute ? "A:0" : "A:1");
    if (!mute) expect(g.actions().some((a) => a.kind === "retreat")).toBe(false);
  },
);
test("the verified Pidove line supports both normal evolution and Rare Candy", () => {
  const a = source("GC-000898"),
    b = source("GC-000899"),
    c = source("GC-000900"),
    candy = source("GC-001865");
  const normal = testGame([a, b, c], [pass, pass, evolve(b), pass, pass, evolve(c)]);
  expect(normal.s.players.A.active!.layers).toHaveLength(3);
  const fast = testGame([a, c, candy], [pass, pass, evolve(c, 0, candy)]);
  expect(fast.s.players.A.active!.layers[1]?.card).toBe("A:1");
});
test.each([false, true])("Porygon transfers a whole rival Energy only on heads=%s", (heads) => {
  const g = testGame(
    [source("GC-000531"), G],
    [attach(G), pass, attach(special), pass, hit("E0665"), ...(heads ? [pick(), host()] : [])],
    { B: [dummy, dummy, special], bench: { B: [1] }, tape: [heads] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(1);
  expect(g.s.players.B.bench[0]!.attachments).toHaveLength(Number(heads));
  expect(g.s.players.B.active!.attachments).toHaveLength(Number(!heads));
});
test("Elgyem chooses two distinct opposing hosts and can pull a benched Energy forward", () => {
  const g = testGame(
    [source("GC-001014"), psychic],
    [attach(psychic), pass, attach(G, 1), pass, hit("E1240"), pick(), host()],
    { B: [dummy, dummy, G], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.attachments[0]?.card).toBe("B:2");
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});
test.each([0, 1])("Toedscruel moves a rival Energy only when accepted, answer=%i", (answer) => {
  const e = source("GC-000325");
  const g = testGame(
    [source("GC-000319"), G, e],
    [
      attach(G),
      pass,
      attach(G),
      pass,
      evolve(e),
      hit("E1464"),
      opt(answer),
      ...(answer ? [pick(), host()] : []),
    ],
    { B: [dummy, G, dummy], bench: { B: [2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(3);
  expect(g.s.players.B.bench[0]!.attachments).toHaveLength(answer);
});
test("Rocket's Zapdos gets the printed bonus only with its named special Energy", () => {
  const e = source("GC-001707");
  const g = testGame([source("GC-000037"), L, e], [attach(L), pass, pass, attach(e), hit("E2417")]);
  expect(g.s.players.B.active!.damageCounters).toBe(12);
});
test("Claydol discards every attached Energy after damage", () => {
  const e = source("GC-000077");
  const g = testGame(
    [source("GC-000076"), e, psychic, psychic, G],
    [attach(psychic), pass, pass, evolve(e), attach(psychic), pass, pass, attach(G), hit("E3008")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(22);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.discard.slice().sort()).toEqual(["A:2", "A:3", "A:4"]);
});
test("self and rival switches have different actors and endpoints", () => {
  const first = testGame([source("GC-000749"), dummy, G], [attach(G), hit("E0539"), host()], {
    bench: { A: [1] },
  });
  expect(first.s.players.A.active!.layers[0]!.card).toBe("A:1");
  const g = testGame(
    [source("GC-001256"), G],
    [
      attach(G),
      hit("E0373"),
      prompt((p) => ({ kind: "select_target", target: String(p.options[1]) }), "B"),
    ],
    { B: [dummy, dummy, dummy], bench: { B: [1, 2] } },
  );
  expect(g.s.players.B.active!.layers[0]!.card).toBe("B:2");
  expect(g.s.players.B.bench[1]!.damageCounters).toBe(1);
});
test.each([true, false])(
  "Gloom checks protection on the chosen bench target, protected=%s",
  (guard) => {
    const target = basic("chosen", { protections: { preventAttackEffects: guard } });
    const active = basic("old", { protections: { preventAttackEffects: !guard } });
    const e = source("GC-000097");
    const g = testGame(
      [source("GC-000096"), e, G],
      [attach(G), pass, pass, evolve(e), hit("E0998"), host()],
      { B: [active, target], bench: { B: [1] } },
    );
    expect(g.s.players.B.active!.layers[0]!.card).toBe(guard ? "B:0" : "B:1");
  },
);
test.each([true, false])(
  "pre-damage switch requires a real change of defender, protected=%s",
  (guard) => {
    const b = basic("new active", { protections: { preventAttackEffects: guard } });
    const g = testGame(
      [source("GC-001032"), water],
      [attach(water), hit("E1012"), { decide: ["A", { kind: "resolve", index: 0 }] }],
      { B: [dummy, b], bench: { B: [1] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(guard ? 0 : 2);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(0);
  },
);
test("self and opposing mill each use the top card of the named deck", () => {
  const own = testGame(
    [source("GC-001763"), source("GC-001789")],
    [attach(source("GC-001789")), hit("E1899")],
  );
  const rival = testGame([source("GC-001251"), G], [attach(G), hit("E1517")]);
  expect(own.s.players.A.discard).toEqual(["A:14"]);
  expect(rival.s.players.B.discard).toEqual(["B:13"]);
});
