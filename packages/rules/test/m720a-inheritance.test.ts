import { expect, test } from "vitest";
import {
  Energy,
  readMatch,
  type CardDefinition,
  type CardInstanceId,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, slot } from "./duel.js";
import * as f from "./m71-fixture.js";
import { equip, evolve, field, opening } from "./m710-fixture.js";

const tool = f.source("GC-001755"),
  baton = f.source("GC-001527"),
  cod = f.source("GC-000408"),
  fish = f.source("GC-000766"),
  ray = f.source("GC-000066"),
  pearl = f.source("GC-000765"),
  pika = f.source("GC-000061"),
  water = f.source("GC-001786");
const victim = basic("Water victim", { hp: 150, attribute: Energy.Water, retreat: 4 });
const hitter = basic("Lethal attacker", {
  attacks: [{ id: "strike", name: "strike", cost: [], damage: 300 }],
});
const unit: CardDefinition = {
  ...identity("Whole dual Water Lightning"),
  category: "energy",
  basic: false,
  energyProfile: {
    units: [
      [Energy.Water, Energy.Lightning],
      [Energy.Water, Energy.Lightning],
    ],
  },
};
const fight = [f.pass, f.hit("strike")];
const wait = f.check((s, g) => {
  expect(s.window).toBe("K");
  expect(s.pendingPrizes).toEqual([]);
  for (const o of observers) {
    const v = readMatch(s, o, g.scripts);
    if (v.role === "verifier") throw Error("unexpected view");
    expect(JSON.stringify(v)).not.toMatch(/"[AB]:\d+"|attachment:|entity:/);
    if (o.role !== "player" || o.seat !== "A") {
      expect(v.prompt).toBeNull();
      expect(v.promptMeta).toBeNull();
      expect(v.players.A.hand).toBeNull();
    }
  }
});
function noDiscard(s: ReturnType<typeof f.testGame>["s"], cards: CardInstanceId[]) {
  for (const card of cards) {
    expect(s.players.A.discard).not.toContain(card);
    expect(s.events.some((e) => e.type === "cardsDiscarded" && e.cards.includes(card))).toBe(false);
  }
  expect(s.events.some((e) => e.type === "reattachmentScheduled")).toBe(false);
}
const silence = (rule: "suppress_tools" | "suppress_energy"): CardDefinition => ({
  ...identity(rule),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
  stadiumRule: rule,
});
test.each([0, 1])("Exp Share chooses only a basic physical card; decline=%i", (n) => {
  const g = f.testGame(
    [victim, f.dummy, tool, water, unit],
    [
      equip(tool, 1),
      f.attach(water),
      ...opening,
      f.attach(unit),
      ...fight,
      wait,
      f.prompt((p) => {
        expect(p).toMatchObject({ min: 0, max: 1 });
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
      }),
    ],
    { B: [hitter], bench: { A: [1] } },
  );
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1 + n);
  if (n) noDiscard(g.s, [g.s.players.A.bench[0]!.attachments[1]!.card]);
});
test.each([3, 4, 5])("Heavy Baton checks exact retreat (%i) and can repeat a destination", (r) => {
  const many = r === 4;
  const host = basic("retreat " + r, {
    hp: 150,
    retreat: 4,
    staticModifiers: [{ kind: "retreat_delta", scope: "self", delta: r - 4 }],
  });
  const g = f.testGame(
    [host, f.dummy, f.dummy, baton, water, water, water],
    [
      equip(baton),
      f.attach(water),
      ...opening,
      f.attach(water),
      ...opening,
      f.attach(water),
      ...fight,
      ...(many ? [wait, f.pick(3), wait, f.host(1), wait, f.host(0), wait, f.host(1)] : []),
    ],
    { B: [hitter], bench: { A: [1, 2] } },
  );
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.players.A.bench.map((b) => b.attachments.length)).toEqual(many ? [1, 2] : [0, 0]);
  noDiscard(
    g.s,
    g.s.players.A.bench.flatMap((b) => b.attachments.map((a) => a.card)),
  );
});
test.each([tool, baton])("$name is silent under Tool suppression", (c) => {
  const stadium = silence("suppress_tools");
  const g = f.testGame(
    [victim, f.dummy, c, water],
    [equip(c, c === tool ? 1 : 0), f.attach(water), f.pass, field(stadium), f.hit("strike")],
    { B: [hitter, stadium], bench: { A: [1] } },
  );
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.players.A.bench[0]!.attachments.filter((a) => a.role === "basic_energy")).toEqual([]);
});
test.each([false, true])(
  "Huntail returns all named basic Water, including a Benched KO; decline=%s",
  (accept) => {
    const fragile = basic("Water bench", { attribute: Energy.Water, hp: 40 });
    const spread = basic("Spread", {
      attacks: [
        {
          id: "spread",
          name: "spread",
          cost: [],
          damage: 0,
          targets: { all: true, benchDamage: 40 },
        },
      ],
    });
    const g = f.testGame(
      [f.dummy, fragile, pearl, fish, water, water, unit],
      [
        f.attach(water, 1),
        ...opening,
        evolve(fish, 2),
        f.attach(unit, 1),
        ...opening,
        f.attach(water, 1),
        f.pass,
        f.hit("spread"),
        wait,
        f.opt(Number(accept)),
      ],
      { B: [spread], bench: { A: [1, 2] } },
    );
    expect(g.prompt("B").kind).toBe("prize");
    expect(g.s.players.A.hand.includes("A:4" as CardInstanceId)).toBe(accept);
    expect(g.s.players.A.hand.includes("A:5" as CardInstanceId)).toBe(accept);
    expect(g.s.players.A.discard).toContain("A:6");
    if (accept) noDiscard(g.s, ["A:4", "A:5"] as CardInstanceId[]);
  },
);
test.each([false, true])(
  "Raichu transfers the whole multi-unit Lightning card, but not under Energy silence: %s",
  (off) => {
    const stadium = silence("suppress_energy");
    const g = f.testGame(
      [victim, pika, ray, unit],
      [
        f.attach(unit),
        ...opening,
        evolve(ray, 1),
        f.pass,
        ...(off ? [field(stadium)] : []),
        f.hit("strike"),
        ...(off ? [] : [wait, f.pick()]),
      ],
      { B: [hitter, stadium], bench: { A: [1] } },
    );
    expect(g.prompt("B").kind).toBe("prize");
    expect(g.s.players.A.bench[0]!.attachments).toHaveLength(off ? 0 : 1);
    if (!off)
      noDiscard(
        g.s,
        g.s.players.A.bench[0]!.attachments.map((a) => a.card),
      );
  },
);
test.each([0, 2])(
  "Veluza chooses at most two physical Water cards for just one recipient, n=%i",
  (n) => {
    const g = f.testGame(
      [cod, f.dummy, f.dummy, unit, water, f.G],
      [
        f.attach(unit),
        ...opening,
        f.attach(water),
        ...opening,
        f.attach(f.G),
        ...fight,
        wait,
        f.prompt((p) => {
          expect(p.options.length).toBe(2);
          return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
        }),
        ...(n ? [wait, f.host(1)] : []),
      ],
      { B: [hitter], bench: { A: [1, 2] } },
    );
    expect(g.prompt("B").kind).toBe("prize");
    expect(g.s.players.A.bench.map((b) => b.attachments.length)).toEqual([0, n]);
    noDiscard(
      g.s,
      g.s.players.A.bench[1]!.attachments.map((a) => a.card),
    );
  },
);
test("effect knockout skips all K2 transfer", () => {
  const effect = basic("Effect KO", {
    attacks: [
      {
        id: "ko",
        name: "ko",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "behavior", id: "knockout.defender" }],
      },
    ],
  });
  const g = f.testGame(
    [victim, f.dummy, tool, water],
    [equip(tool, 1), f.attach(water), f.pass, f.hit("ko")],
    { B: [effect], bench: { A: [1] } },
  );
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
});
test("a silenced reacting native ability never reserves a transfer", () => {
  const effect = basic("Ability silence", {
    attacks: hitter.attacks,
    abilities: [slot("test.silence-ko")],
  });
  const g = f.testGame([cod, f.dummy, water], [f.attach(water), ...fight], {
    B: [effect],
    bench: { A: [1] },
    scripts: [
      {
        id: "test.silence-ko",
        onQuerySuppression: ({ slot }) => slot.script === "std.ko-share-water",
      },
    ],
  });
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.players.A.bench[0]!.attachments).toEqual([]);
});
test("Veluza with no Bench creates no impossible mandatory selection", () => {
  const g = f.testGame([cod, water], [f.attach(water), ...fight], { B: [hitter] });
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.players.A.active).toBeNull();
});
