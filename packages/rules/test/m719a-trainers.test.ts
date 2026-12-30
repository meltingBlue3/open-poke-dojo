import { toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import type { ScenarioStep } from "./table-scenarios.js";
import { expect, test } from "vitest";
import {
  Energy,
  queryEffectiveRetreat,
  queryEffectiveMaxHP,
  remainingPrizes,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, order } from "./duel.js";
import {
  G,
  L,
  attach,
  check,
  dummy,
  drain,
  hit,
  host,
  notPlayable,
  pass,
  pay,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import {
  draw,
  equip,
  evolve,
  field,
  item,
  opening,
  pad,
  paired,
  prize,
  promote,
} from "./m710-fixture.js";
const tower = source("GC-001592");
const rush = (name: string, cost: (typeof Energy.Colorless)[] = []) =>
  basic(name, {
    hp: 300,
    attacks: [
      { id: "rush", name: "rush", damage: 80, cost, targets: { benchDamage: 40, all: true } },
    ],
  });
const retreat = (a: number, b: number) =>
  check((s, g) => {
    const pos = rulesPosition(s, g.scripts);
    expect(
      [s.players.A.active!, s.players.B.active!].map((e) => queryEffectiveRetreat(pos, e)),
    ).toEqual([a, b]);
  });
test("N's PP Up needs both a Basic Energy in public discard and an N bench host; it does not spend manual attachment", () => {
  const c = source("GC-001678"),
    n = basic("N的测试"),
    payOne = pay(1);
  const g = testGame(
    [dummy, n, c, G, L, payOne],
    [notPlayable(c), play(payOne), pick(1), play(c), pick(1), host(), attach(L)],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.bench[0]!.attachments[0]?.role).toBe("basic_energy");
  testGame([n, dummy, c, G, payOne], [play(payOne), pick(1), notPlayable(c)], {
    bench: { A: [1] },
  });
});
test("Paradise matches the exact Psyduck name and expires on replacement", () => {
  const p = source("GC-001357"),
    duck = basic("可达鸭", { retreat: 2 });
  for (const rival of ["小霞的可达鸭", "哥达鸭"])
    testGame([duck, p], [field(p), retreat(1, 2), pass, field(tower), retreat(2, 2)], {
      B: [basic(rival, { retreat: 2 }), tower],
    });
});
test.each([0, 2])(
  "Hop's Bag benches exactly %i filtered Basics from deck, without hand placement",
  (n) => {
    const c = source("GC-001682"),
      target = basic("赫普的测试"),
      other = basic("普通测试");
    const g = testGame(
      [...pad([dummy, c], 14), target, other, target],
      [
        play(c),
        prompt((p) => {
          expect(p.options).toHaveLength(2);
          expect([p.min, p.max]).toEqual([0, 2]);
          return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
        }),
      ],
      { tape: [order(46 - n)] },
    );
    expect(g.s.players.A.bench).toHaveLength(n);
    expect(g.s.events.some((e) => e.type === "handCardsBenched")).toBe(false);
  },
);
test("Hop's Bag cannot be declared when bench is full", () => {
  const c = source("GC-001682");
  testGame(
    [dummy, basic("one"), basic("two"), basic("three"), basic("four"), basic("five"), c],
    [notPlayable(c)],
    { bench: { A: [1, 2, 3, 4, 5] } },
  );
});
test.each([true, false])(
  "Hop's Band's discount and Active-only damage share tool suppression: %s",
  (off) => {
    const c = source("GC-001687"),
      h = rush("赫普的测试", [Energy.Colorless]);
    const g = testGame(
      [h, c, G, tower],
      [equip(c), ...(off ? [field(tower), attach(G)] : []), hit("rush")],
      { B: [dummy, dummy], bench: { B: [1] } },
    );
    expect([g.s.players.B.active!.damageCounters, g.s.players.B.bench[0]!.damageCounters]).toEqual([
      off ? 8 : 11,
      4,
    ]);
  },
);
test("Postwick works for both seats, never on Bench damage", () => {
  const c = source("GC-001703"),
    h = rush("赫普的测试");
  const g = testGame([h, dummy, c], [field(c), hit("rush"), hit("rush")], {
    B: [h, dummy],
    bench: { A: [1], B: [1] },
  });
  for (const p of Object.values(g.s.players))
    expect([p.active!.damageCounters, p.bench[0]!.damageCounters]).toEqual([11, 4]);
});
test.each([
  ["派帕的测试", 0],
  ["普通测试", 5],
] as const)("Sandwich checks actual Active name: %s", (name, left) => {
  const c = source("GC-001681");
  const g = testGame([basic(name), c], [notPlayable(c), pass, hit("rush"), play(c)], {
    B: [rush("attacker")],
  });
  expect(g.s.players.A.active!.damageCounters).toBe(left);
});
test.each([true, false])(
  "Lillie's Pearl changes the opposing attack-damage award only on its named host: %s",
  (eligible) => {
    const c = source("GC-001688"),
      victim = basic(eligible ? "莉莉艾的测试" : "普通测试", {
        hp: 10,
        prizes: 2,
        ruleTags: ["ex"],
      });
    const g = testGame(
      [victim, dummy, c],
      [
        equip(c),
        pass,
        hit("hit"),
        ...(eligible
          ? [prize("B")]
          : [{ decide: ["B", { kind: "prize", slots: [0, 1] }] } as ScenarioStep]),
        promote("A"),
      ],
      { bench: { A: [1] } },
    );
    expect(remainingPrizes(g.s.players.B)).toBe(eligible ? 5 : 4);
  },
);
test.each([true, false])(
  "Rocket's Hypnotizer sleeps the original attacker only for its Rocket host: %s",
  (yes) => {
    const c = source("GC-001712");
    const g = testGame(
      [basic(yes ? "火箭队的测试" : "普通测试"), c],
      [equip(c), pass, hit("hit")],
      { tape: yes ? [false] : [] },
    );
    expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe(yes ? "sleep" : undefined);
  },
);
test("Energy Retrieval reuses old definition; no eligible public card rejects, otherwise 1..2 Basic Energy", () => {
  const c = source("GC-001733"),
    discard = pay(3);
  testGame(
    [dummy, c, G, L, special, discard],
    [
      notPlayable(c),
      play(discard),
      pick(3),
      play(c),
      prompt((p) => {
        expect([p.min, p.max, p.options.length]).toEqual([1, 2, 2]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  );
});
test.each([
  [false, "ex", 11],
  [true, "ex", 8],
  [false, "V", 8],
  [false, "GX", 8],
] as const)("Bravery Charm: rule box=%s defender=%s", (box, target, expected) => {
  const c = source("GC-001721"),
    p = { ...rush("tester"), hasRuleBox: box },
    v = basic("rival", { ruleTags: [target], hp: 300 });
  const g = testGame([p, c], [equip(c), hit("rush")], { B: [v, v], bench: { B: [1] } });
  expect([g.s.players.B.active!.damageCounters, g.s.players.B.bench[0]!.damageCounters]).toEqual([
    expected,
    4,
  ]);
});
test("Gravity replacement removes Basic HP on both boards and resolves KO at the checkpoint", () => {
  const c = source("GC-001639"),
    p = basic("low hp", { hp: 80 }),
    h = rush("attacker");
  const g = testGame(
    [p, dummy, c, tower],
    [
      field(c),
      check((s, g) => {
        const pos = rulesPosition(s, g.scripts);
        expect(queryEffectiveMaxHP(pos, s.players.A.active!)).toBe(110);
        expect(queryEffectiveMaxHP(pos, s.players.B.active!)).toBe(330);
      }),
      pass,
      hit("rush"),
      field(tower),
      prize("B"),
      promote("A"),
    ],
    { B: [h], bench: { A: [1] } },
  );
  expect(g.s.players.A.discard).toContain("A:0");
});
test("removing Basic HP by evolving checks the evolved form immediately", () => {
  const c = source("GC-001639"),
    p = basic("fragile", { hp: 80 }),
    one = basic("fragile stage 1", { basic: false, stage: "stage1", evolvesFrom: p.name, hp: 80 });
  const g = testGame(
    [p, dummy, c, one],
    [field(c), pass, hit("rush"), evolve(one), prize("B"), promote("A")],
    { B: [rush("attacker")], bench: { A: [1] } },
  );
  expect(g.s.players.A.discard).toContain("A:3");
});
test.each([
  [0, 2],
  [1, 4],
] as const)("Iwan and Fuko checks the post-draw hand, extra starting draw=%i", (more, n) => {
  const c = source("GC-001645"),
    d = draw(2);
  let before = 0;
  testGame(
    [dummy, c, d],
    [
      ...opening,
      ...(more ? [play(d)] : []),
      check((s) => {
        before = s.players.A.deck.length;
      }),
      play(c),
      check((s) => expect(before - s.players.A.deck.length).toBe(n)),
    ],
  );
});
test("Iwan and Fuko cannot play on empty deck, additional draw never overdraws", () => {
  const c = source("GC-001645"),
    empty = drain("self"),
    thin = draw(44);
  testGame([dummy, c, empty], [...opening, play(empty), notPlayable(c)]);
  const g = testGame([dummy, c, thin], [...opening, play(thin), play(c)]);
  expect(g.s.players.A.deck).toHaveLength(0);
});
test("Pokemon Center Lady allows condition-only recovery and rejects entirely healthy boards", () => {
  const c = source("GC-001741"),
    confuse = item("confuse", { kind: "condition", side: "self", spec: { kind: "confusion" } });
  const g = testGame(
    [dummy, c, confuse],
    [...opening, notPlayable(c), play(confuse), play(c), host()],
  );
  expect(g.s.players.A.active!.conditions.exclusive).toBeNull();
});
test("Pokemon Center Lady heals only the chosen damaged bench Pokemon", () => {
  const c = source("GC-001741");
  const g = testGame([dummy, dummy, c], [pass, hit("rush"), play(c), host(1)], {
    B: [rush("tester")],
    bench: { A: [1] },
  });
  expect([g.s.players.A.active!.damageCounters, g.s.players.A.bench[0]!.damageCounters]).toEqual([
    8, 0,
  ]);
});
test.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
] as const)("Energy Coin has exactly one search+shuffle branch: %s/%s", (a, b) => {
  const c = source("GC-001716");
  const g = testGame([...pad([dummy, c], 14), G], [play(c), ...(a && b ? [pick(1), host()] : [])], {
    tape: [a, b, ...(a && b ? [order(45)] : [])],
  });
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(a && b ? 1 : 0);
  expect(g.s.players.A.active!.attachments.length).toBe(a && b ? 1 : 0);
});
test("Headband removes a Colorless surcharge even from an otherwise entirely typed attack", () => {
  const h = basic("赫普的测试", {
      attacks: [{ id: "grass", name: "grass", cost: [Energy.Grass], damage: 10 }],
    }),
    c = source("GC-001687"),
    league = source("GC-001505");
  const g = testGame([h, c, league, G], [field(league), equip(c), attach(G), hit("grass")]);
  expect(g.s.players.B.active!.damageCounters).toBe(4);
});
test("Lotto Stick's hidden four are visible only to the player; zero selections still shuffle", () => {
  const c = source("GC-001708"),
    s = source("GC-001741");
  const g = paired((swap) => ({
    A: [...pad([dummy, c, G, L, s], 14), s, ...(swap ? [L, G] : [G, L]), s],
    steps: [
      play(c),
      prompt((p, g) => {
        expect(p.candidates?.map((x) => x.print)).toEqual(
          g.s.players.A.deck.slice(0, 4).map((id) => g.s.instances[id]!.printId),
        );
        return { kind: "select_cards", cards: [] };
      }),
      pick(0),
    ],
    tape: [order(46)],
  }));
  expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(false);
});
test("Lotto Stick can publicly take multiple Supporters, never the fifth card", () => {
  const c = source("GC-001708"),
    s = source("GC-001741");
  const g = testGame(
    [...pad([dummy, c], 14), s, G, s, s, s],
    [
      play(c),
      pick(0),
      prompt((p) => {
        expect([p.options.length, p.min, p.max]).toEqual([3, 0, 3]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
    { tape: [order(43)] },
  );
  expect(g.s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []))).toEqual([
    "A:14",
    "A:16",
    "A:17",
  ]);
});
test("Fluorite discards every attached Energy but heals only own Tera; the machine expires", () => {
  const c = source("GC-001627"),
    t = basic("healable", { hp: 300, ruleTags: ["tera"] }),
    rainbow: CardDefinition = {
      ...special,
      energyProfile: { units: [[Energy.Grass], [Energy.Water], [Energy.Psychic]] },
    };
  const g = testGame(
    [t, dummy, c, rainbow, G],
    [attach(rainbow), pass, hit("rush"), attach(G), equip(c), hit("Y1535.fluorite")],
    { B: [rush("attacker")], bench: { A: [1] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.active!.damageCounters).toBe(0);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(4);
  expect(g.s.players.A.discard).toEqual(expect.arrayContaining(["A:2", "A:3", "A:4"]));
});
test("double heads may decline the private Energy search and still shuffles", () => {
  const c = source("GC-001716");
  const g = testGame([dummy, c], [play(c), pick(0)], { tape: [true, true, order(46)] });
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});
const frozen = process.env.OPD_BATCH_SQLITE;
test.skipIf(!frozen)(
  "all 25 reviewed unique G/H/I prints match the immutable seven-column source projection",
  async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const url = pathToFileURL(frozen!);
    url.search = "?mode=ro&immutable=1";
    const db = new DatabaseSync(url.href, { readOnly: true });
    try {
      db.exec("PRAGMA query_only=ON");
      const ids = [
        "cn:10888",
        "cn:12347",
        "cn:12570",
        "cn:14193",
        "cn:14354",
        "cn:14644",
        "cn:15088",
        "cn:16820",
        "cn:18765",
        "cn:18776",
        "cn:19263",
        "cn:20141",
        "cn:20145",
        "cn:20146",
        "cn:20152",
        "cn:20153",
        "cn:20169",
        "cn:20682",
        "cn:20710",
        "cn:20770",
        "cn:20773",
        "cn:22393",
        "cn:22534",
        "cn:22868",
        "cn:22871",
      ];
      const row = db.prepare(
        "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards WHERE id=?",
      );
      const actual = ids.map((id) => Object.values(row.get(toCnSourceRow(id))!));
      expect(createHash("sha256").update(JSON.stringify(actual)).digest("hex")).toBe(
        "df13f643007b349b725d1ae0354c32ac82ac9936b960b3b6aa80b306dbbdcb17",
      );
    } finally {
      db.close();
    }
  },
);
