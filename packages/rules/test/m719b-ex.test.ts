import { expect, test } from "vitest";
import {
  Energy,
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  readMatch,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, observers } from "./duel.js";
import * as f from "./m71-fixture.js";
import { evolve, opening, item, field, promote } from "./m710-fixture.js";
const real = (id: string) => {
  const d = f.source(id);
  if (d.category !== "pokemon") throw Error("pokemon");
  return d;
};
const rainbow: CardDefinition = {
  ...identity("M719b four units"),
  category: "energy",
  basic: false,
  energyProfile: { units: Array.from({ length: 4 }, () => Object.values(Energy)) },
};
const fat = real("GC-001369"),
  spider = real("GC-001374"),
  monkey = real("GC-001454"),
  guard = real("GC-001472"),
  ghost = real("GC-001377"),
  mud = real("GC-001412"),
  mice = real("GC-001458"),
  king = real("GC-001668");
const attack = (d: typeof fat, i = 0) => f.hit(d.attacks[i]!.id);
const hp = (n: number) =>
  f.check((s, g) =>
    expect(queryEffectiveMaxHP(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(n),
  );
const tall = basic("opposing 300", {
  hp: 600,
  attacks: [{ id: "hit", name: "hit", damage: 300, cost: [] }],
});
const removeEnergy = item("remove their special", {
  kind: "discard_attached_energy",
  target: "opponent_active",
  count: 1,
});
test("Wigglytuff grows once; removing its special Energy gives a checkpoint KO before another action", () => {
  const g = f.testGame(
    [real("GC-000086"), fat, rainbow],
    [
      ...opening,
      evolve(fat),
      hp(250),
      f.attach(rainbow),
      hp(350),
      f.pass,
      f.hit("hit"),
      f.pass,
      f.play(removeEnergy),
      f.prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
    ],
    { B: [tall, removeEnergy] },
  );
  expect(g.s.events.some((e) => e.type === "knockout" && e.seat === "A")).toBe(true);
});
test.each([false, true])("Wigglytuff supporter from hand: %s", (played) => {
  const supporter: CardDefinition = {
    ...identity("actual supporter"),
    category: "trainer",
    subtype: "supporter",
    requires: "none",
    effect: [{ kind: "draw_cards", count: 1 }],
  };
  const g = f.testGame(
    [real("GC-000086"), fat, rainbow, supporter],
    [
      ...opening,
      evolve(fat),
      f.attach(rainbow),
      ...(played ? [f.play(supporter)] : []),
      attack(fat),
    ],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(played ? 18 : 9);
});
test("two Spidops stack against only the opposing Active; Trap's damage uses effective retreat", () => {
  const b = real("GC-000233");
  const g = f.testGame(
    [b, b, spider, spider, rainbow],
    [
      ...opening,
      evolve(spider),
      evolve(spider, 1),
      f.attach(rainbow),
      f.check((s, g) => {
        const q = rulesPosition(s, g.scripts);
        expect(queryEffectiveRetreat(q, s.players.B.active!)).toBe(3);
        expect(queryEffectiveRetreat(q, s.players.B.bench[0]!)).toBe(1);
      }),
      attack(spider),
    ],
    { bench: { A: [1], B: [1] }, B: [f.dummy, f.dummy] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});
test.each([0, 7, 12])(
  "Annihilape places exactly %i before damage, not a recoil after damage",
  (n) => {
    const g = f.testGame(
      [real("GC-000122"), real("GC-000127"), monkey, rainbow],
      [
        ...opening,
        evolve(real("GC-000127")),
        f.attach(rainbow),
        ...opening,
        evolve(monkey),
        attack(monkey),
        f.opt(n),
      ],
    );
    expect(g.s.players.A.active!.damageCounters).toBe(n);
    expect(g.s.players.B.active!.damageCounters).toBe(n * 2);
  },
);
test("Annihilape with 10 HP can choose 12; the lethal damage resolves before the joint KO checkpoint", () => {
  const seed = item(
    "pre-damage counters",
    { kind: "select_target", side: "self", zone: "active" },
    { kind: "place_counter", count: 31 },
  );
  const victim = basic("joint knockout", { hp: 240 });
  const g = f.testGame(
    [real("GC-000122"), real("GC-000127"), monkey, rainbow, seed, f.dummy],
    [
      ...opening,
      evolve(real("GC-000127")),
      f.attach(rainbow),
      ...opening,
      evolve(monkey),
      f.play(seed),
      f.host(),
      attack(monkey),
      f.opt(12),
    ],
    { B: [victim, f.dummy], bench: { A: [5], B: [1] } },
  );
  const es = g.s.events;
  const damage = es.findIndex((e) => e.type === "damage" && e.trace.D6 === 240);
  expect(damage).toBeGreaterThan(-1);
  const kos = es.flatMap((e, i) => (e.type === "knockout" ? [i] : []));
  expect(kos).toHaveLength(2);
  expect(kos.every((i) => i > damage)).toBe(true);
});
test("Toedscruel guards only energized teammates from attack effects and never reduces attack damage", () => {
  const user = basic("counter hit", {
    attacks: [
      {
        id: "hit",
        name: "hit",
        damage: 30,
        cost: [],
        a5Effect: [
          { kind: "select_target", side: "opponent", zone: "active" },
          { kind: "place_counter", count: 3 },
        ],
      },
    ],
  });
  const g = f.testGame(
    [real("GC-000320"), guard, rainbow],
    [
      ...opening,
      evolve(guard),
      f.attach(rainbow),
      f.pass,
      f.hit("hit"),
      f.prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
    ],
    { B: [user] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(3);
});
test("Toedscruel counts Grass-energized bench Pokémon rather than units", () => {
  const g = f.testGame(
    [real("GC-000320"), guard, rainbow, f.special, f.dummy],
    [f.attach(f.special, 1), ...opening, evolve(guard), f.attach(rainbow), attack(guard)],
    { bench: { A: [4] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
});
test("Banette privately inspects the actual rival hand and counts only Trainers", () => {
  const t = item("trainer", { kind: "draw_cards", count: 1 });
  const g = f.testGame(
    [real("GC-000753"), ghost, rainbow],
    [...opening, evolve(ghost), f.attach(rainbow), attack(ghost, 1), f.pick(0)],
    { B: [f.dummy, t, t, f.G] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  const e = [...g.s.events].reverse().find((e) => e.type === "cardsInspected" && e.seat === "A");
  expect(e?.type).toBe("cardsInspected");
  for (const o of observers.slice(1)) {
    const view = readMatch(g.s, o, g.scripts);
    if (view.role === "verifier") throw Error("expected player-facing projection");
    expect(
      view.events.some((v) => v.type === "cardsInspected" && "seat" in v && v.seat === "A"),
    ).toBe(false);
  }
});
test("Banette item lock prevents playing an Item from the rival hand", () => {
  const t = item("locked", { kind: "draw_cards", count: 1 });
  f.testGame(
    [real("GC-000753"), ghost, rainbow],
    [...opening, evolve(ghost), f.attach(rainbow), attack(ghost), f.notPlayable(t)],
    { B: [f.dummy, t] },
  );
});
test.each([false, true])(
  "Clodsire's stadium gate, optional action and coin lock: heads=%s",
  (heads) => {
    const track: CardDefinition = {
      ...identity("field"),
      category: "trainer",
      subtype: "stadium",
      requires: "none",
      effect: [],
    };
    const slot = mud.abilities[0]!.id,
      act = { kind: "ability", target: 0, slot } as const;
    f.testGame(
      [real("GC-000048"), mud, rainbow, track],
      [
        ...opening,
        evolve(mud),
        f.attach(rainbow),
        f.check((_, g) => expect(g.actions()).not.toContainEqual(act)),
        field(track),
        { act },
        f.check((s, g) => {
          expect(s.players.B.active!.conditions.poison?.counters).toBe(1);
          expect(g.actions()).not.toContainEqual(act);
        }),
        attack(mud),
        f.pass,
        f.check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(heads)),
      ],
      { tape: [heads] },
    );
  },
);
test("Maushold counts the active and named bench family, but not the underlying evolution card", () => {
  const parent = real("GC-000258");
  const g = f.testGame(
    [parent, parent, mice, rainbow],
    [...opening, evolve(mice), f.attach(rainbow), attack(mice), f.hit("hit")],
    { bench: { A: [1] }, B: [tall] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(18); // 120 attack + six response counters
});
test("The named Rocket Nidoking line poisons for eight and the next checkup uses eight", () => {
  const base = real("GC-000009"),
    middle = real("GC-000010");
  const g = f.testGame(
    [base, middle, king, rainbow],
    [...opening, evolve(middle), f.attach(rainbow), ...opening, evolve(king), attack(king)],
  );
  expect(g.s.players.B.active!.conditions.poison?.counters).toBe(8);
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});

const sealHit = basic("suppress after damage", {
  hp: 600,
  attacks: [
    {
      id: "hit",
      name: "hit",
      cost: [],
      damage: 300,
      a5Effect: [
        {
          kind: "modifier",
          side: "opponent",
          modifier: {
            kind: "suppress_abilities",
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
            value: 1,
          },
        },
      ],
    },
  ],
});
test("A5 ability loss removes Wigglytuff's HP before prizes", () => {
  const g = f.testGame(
    [real("GC-000086"), fat, rainbow],
    [...opening, evolve(fat), f.attach(rainbow), hp(350), f.pass, f.hit("hit")],
    { B: [sealHit] },
  );
  expect(g.s.events.some((e) => e.type === "knockout" && e.seat === "A")).toBe(true);
});
test("A5 ability suppression cancels Maushold's A6 response even after A4 damage", () => {
  const g = f.testGame(
    [real("GC-000258"), mice],
    [...opening, evolve(mice), f.pass, f.hit("hit")],
    { B: [sealHit] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});
test("Poltchageist recovers exactly one public basic Grass rather than an arbitrary energy", () => {
  const tea = real("GC-000465"),
    cost = f.pay(2);
  const g = f.testGame(
    [tea, cost, f.G, f.L, rainbow],
    [f.play(cost), f.pick(2), f.attach(rainbow), attack(tea), f.pick()],
  );
  expect(
    g.s.players.A.discard.some(
      (c) => g.config.content.prints[g.s.instances[c]!.printId]!.gameplayId === f.L.gameplayId,
    ),
  ).toBe(true);
  expect(
    g.s.players.A.discard.some(
      (c) => g.config.content.prints[g.s.instances[c]!.printId]!.gameplayId === f.G.gameplayId,
    ),
  ).toBe(false);
});
test("Rocket Golbat can accept its hand-evolution trigger against a Tera bench", () => {
  const lower = real("GC-000015");
  const g = f.testGame(
    [real("GC-000014"), lower],
    [...opening, evolve(lower), f.opt(1), f.host(1)],
    {
      bench: { B: [1] },
      B: [f.dummy, basic("tera", { ruleTags: ["tera"] })],
    },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(2);
});

const crobat = real("GC-001669");
test("Crobat hand evolution chooses two distinct recipients and returns its layers, not energy", () => {
  const lower = f.source("GC-000015"),
    b = f.source("GC-000014");
  const g = f.testGame(
    [b, lower, crobat, rainbow, f.dummy],
    [
      ...opening,
      evolve(lower),
      f.opt(0),
      f.attach(rainbow),
      ...opening,
      evolve(crobat),
      f.opt(1),
      f.prompt((p) => {
        expect(p.total).toBe(4);
        return { kind: "allocate_counters", allocations: [2, 2] };
      }),
      attack(crobat),
      f.opt(1),
      promote("A"),
    ],
    {
      bench: { A: [4], B: [1] },
      B: [f.dummy, basic("Tera reserve", { hp: 600, ruleTags: ["tera"] })],
    },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(14);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(2);
  expect(g.s.players.A.discard).toHaveLength(1);
  expect(g.s.events.filter((e) => e.type === "returned")).toHaveLength(3);
});
test("Crobat's only Pokemon can return to hand and cause defeat", () => {
  const g = f.testGame(
    [f.source("GC-000014"), f.source("GC-000015"), crobat, rainbow],
    [
      ...opening,
      evolve(f.source("GC-000015")),
      f.opt(0),
      f.attach(rainbow),
      ...opening,
      evolve(crobat),
      f.opt(0),
      attack(crobat),
      f.opt(1),
    ],
  );
  expect(g.s.players.A.active).toBeNull();
});
