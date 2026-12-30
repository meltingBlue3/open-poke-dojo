import { expect, test } from "vitest";
import { Energy, type Action, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, identity, order, slot } from "./duel.js";
import {
  attach,
  check,
  drain,
  dummy,
  F,
  G,
  hit,
  host,
  opt,
  pass,
  pay,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { evolve, field, opening, pad, prize, promote } from "./m710-fixture.js";
import { battery, retreat } from "./m714-fixture.js";

const moon = source("GC-001494"),
  wellspring = source("GC-001553"),
  psyduck = source("GC-000116"),
  golduckDamp = source("GC-000118"),
  mistyPsyduck = source("GC-000019"),
  magnemite = source("GC-000173"),
  magneton = source("GC-000178"),
  pineco = source("GC-000601"),
  forretress = source("GC-001428"),
  larvitar = source("GC-000648"),
  pupitar = source("GC-000652"),
  golduck151 = source("GC-000117"),
  duskull = source("GC-000754"),
  dusclops = source("GC-000755"),
  dusknoir = source("GC-000853"),
  water = source("GC-001786"),
  lightning = source("GC-001787"),
  hall = source("GC-001589"),
  doubleEnergy: CardDefinition = {
    ...identity("double-energy-test"),
    category: "energy",
    basic: false,
    energyProfile: { units: [[Energy.Colorless], [Energy.Colorless]] },
  };

test.each([
  { label: "ordinary KO triggers 200 attack recoil", protect: false, shield: false, recoil: 200 },
  { label: "effect protection blocks KO and recoil", protect: true, shield: false, recoil: 0 },
  { label: "attack damage prevention prevents recoil", protect: false, shield: true, recoil: 0 },
])("Roaring Moon ex Frenzied Gouging: $label", ({ protect, shield, recoil }) => {
  const user: CardDefinition =
    shield && moon.category === "pokemon"
      ? { ...moon, protections: { preventAttackDamage: true } }
      : moon;
  const target = basic("target", {
    hp: 300,
    protections: { preventAttackEffects: protect },
  });
  const g = testGame(
    [user, battery, dummy],
    [...opening, attach(battery), hit("E0274"), ...(protect ? [] : [prize("A"), promote("B")])],
    {
      B: [target, dummy],
      bench: { A: [2], B: [1] },
    },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(recoil / 10);
  expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(protect ? 0 : 1);
  expect(g.s.events.filter((e) => e.type === "damage")).toHaveLength(recoil ? 1 : 0);
});

test.each(["own", "rival", "decline", "none"] as const)(
  "Roaring Moon ex Calamity Storm stadium discard mode: %s",
  (mode) => {
    const g = testGame(
      [moon, battery, hall],
      [
        ...(mode === "own" || mode === "decline" ? [field(hall)] : []),
        pass,
        ...(mode === "rival" ? [field(hall)] : []),
        pass,
        attach(battery),
        hit("E0331"),
        ...(mode === "none" ? [] : [opt(mode === "decline" ? 0 : 1)]),
      ],
      { B: [dummy, hall] },
    );
    const discarded = mode === "own" || mode === "rival";
    expect(g.s.players.B.active!.damageCounters).toBe(discarded ? 22 : 10);
    expect(Boolean(g.s.stadium)).toBe(mode === "decline");
  },
);

test.each([
  { mode: "normal", benchDef: basic("reserve", { hp: 150 }), expected: 12 },
  { mode: "tera", benchDef: basic("tera-reserve", { hp: 150, ruleTags: ["tera"] }), expected: 0 },
  { mode: "decline", benchDef: basic("reserve", { hp: 150 }), expected: 0 },
] as const)(
  "Wellspring Mask Ogerpon ex Torrential Pump (3 basics): $mode",
  ({ mode, benchDef, expected }) => {
    const g = testGame(
      [wellspring, water, water, water],
      [
        attach(water),
        pass,
        pass,
        attach(water),
        pass,
        pass,
        attach(water),
        hit("E0329"),
        opt(mode === "decline" ? 0 : 1),
        ...(mode === "decline" ? [] : [pick(1), pick(1), pick(1), host(0)]),
      ],
      {
        B: [dummy, benchDef],
        bench: { B: [1] },
        tape: mode === "decline" ? [] : [order(45), order(46), order(47)],
      },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(10);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(expected);
    expect(g.s.players.A.active!.attachments).toHaveLength(mode === "decline" ? 3 : 0);
  },
);

test("Wellspring Mask Ogerpon ex counts energy units (2-unit + 1-unit) and Sob locks retreat", () => {
  const reserve = basic("reserve", { hp: 120 });
  const g = testGame(
    [wellspring, water, doubleEnergy],
    [
      ...opening,
      attach(water),
      hit("E0278"),
      check((_, game) => {
        const ret: Action = { kind: "retreat", bench: 0, discard: [] };
        expect(game.actions()).not.toContainEqual(ret);
        expect(game.rejected(ret)).toBe("rejected");
      }),
      pass,
      attach(doubleEnergy),
      hit("E0329"),
      opt(1),
      pick(1),
      pick(1),
      host(0),
      prize("A"),
    ],
    {
      B: [basic("lead", { hp: 300, retreat: 0 }), reserve],
      bench: { B: [1] },
      tape: [order(45), order(46)],
    },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.bench).toHaveLength(0);
  expect(g.s.players.A.prizes.filter((p) => p.card)).toHaveLength(5);
});

test.each([
  { label: "Psyduck (19994)", bHead: [dummy, psyduck, duskull, dusclops], evolveDamp: false },
  {
    label: "Misty's Psyduck (23138)",
    bHead: [dummy, mistyPsyduck, duskull, dusclops],
    evolveDamp: false,
  },
  {
    label: "Golduck (19995)",
    bHead: [dummy, psyduck, duskull, golduckDamp, dusclops],
    evolveDamp: true,
  },
])(
  "Damp on Bench ($label) suppresses all 4 Standard self-KO abilities on both boards",
  ({ bHead, evolveDamp }) => {
    const discardOne = pay(1);
    const drawFour = {
      ...identity("draw-four-evos"),
      category: "trainer" as const,
      subtype: "item" as const,
      requires: "none" as const,
      effect: [{ kind: "draw_cards" as const, count: 4 }],
    };
    const g = testGame(
      [
        dummy,
        duskull,
        duskull,
        magnemite,
        pineco,
        discardOne,
        drawFour,
        G,
        G,
        G,
        G,
        G,
        G,
        dusclops,
        dusclops,
        magneton,
        forretress,
        dusknoir,
      ],
      [
        play(drawFour),
        pass,
        pass,
        play(discardOne),
        pick(1),
        evolve(dusclops, 1),
        evolve(dusclops, 2),
        evolve(magneton, 3),
        evolve(forretress, 4),
        pass,
        ...(evolveDamp ? [evolve(golduckDamp, 1)] : []),
        evolve(dusclops, 2),
        pass,
        evolve(dusknoir, 2),
        check((_, game) => {
          for (const [target, slotId] of [
            [1, "F0070"],
            [2, "F0069"],
            [3, "F0018"],
            [4, "F0292"],
          ] as const) {
            const act: Action = { kind: "ability", target, slot: slotId };
            expect(game.actions()).not.toContainEqual(act);
            expect(game.rejected(act)).toBe("rejected");
          }
        }),
        pass,
        check((_, game) => {
          const act: Action = { kind: "ability", target: 2, slot: "F0070" };
          expect(game.actions()).not.toContainEqual(act);
          expect(game.rejected(act)).toBe("rejected");
        }),
      ],
      {
        B: bHead,
        bench: { A: [1, 2, 3, 4], B: [1, 2] },
      },
    );
    expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(0);
  },
);

test("Damp loses suppression when suppressed by active gas and restores on retreat", () => {
  const gasLead = basic("weezing", { abilities: [slot("gas")], retreat: 0 });
  const g = testGame(
    [gasLead, duskull, dummy, dusclops],
    [
      ...opening,
      evolve(dusclops, 1),
      check((_, game) => {
        expect(game.actions()).toContainEqual({ kind: "ability", target: 1, slot: "F0070" });
      }),
      retreat,
      check((_, game) => {
        const blast: Action = { kind: "ability", target: 0, slot: "F0070" };
        expect(game.actions()).not.toContainEqual(blast);
        expect(game.rejected(blast)).toBe("rejected");
      }),
    ],
    { B: [dummy, psyduck], bench: { A: [1, 2], B: [1] } },
  );
  expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(0);
});

test("Magneton Overvolt Discharge requires discard basic energy, attaches to Lightning, then KOs self", () => {
  const lightningLead = basic("lightning-lead", { attribute: Energy.Lightning, hp: 220 });
  const discardTwo = pay(2);
  const overvolt: Action = { kind: "ability", target: 1, slot: "F0018" };
  const g = testGame(
    [lightningLead, magnemite, magneton, discardTwo, lightning, G],
    [
      ...opening,
      evolve(magneton, 1),
      check((_, game) => {
        expect(game.actions()).not.toContainEqual(overvolt);
        expect(game.rejected(overvolt)).toBe("rejected");
      }),
      play(discardTwo),
      pick(2),
      { act: overvolt },
      pick(2),
      host(0),
      host(0),
      prize("B"),
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.bench).toHaveLength(0);
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.B.prizes.filter((p) => p.card)).toHaveLength(5);
});

test("Forretress ex Exploding Energy requires non-empty deck, attaches Grass from deck, shuffles, and KOs self", () => {
  const explode: Action = { kind: "ability", target: 1, slot: "F0292" };
  const g = testGame(
    [...pad([dummy, pineco, forretress], 15), G, G],
    [
      ...opening,
      evolve(forretress, 1),
      { act: explode },
      pick(2),
      host(0),
      host(0),
      { decide: ["B", { kind: "prize", slots: [0, 1] }] },
    ],
    { bench: { A: [1] }, tape: [order(43)] },
  );
  expect(g.s.players.A.bench).toHaveLength(0);
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.B.prizes.filter((p) => p.card)).toHaveLength(4);

  const empty = drain("self");
  const emptyDeck = testGame(
    [dummy, pineco, forretress, empty],
    [
      ...opening,
      evolve(forretress, 1),
      play(empty),
      check((_, game) => {
        expect(game.actions()).not.toContainEqual(explode);
        expect(game.rejected(explode)).toBe("rejected");
      }),
    ],
    { bench: { A: [1] } },
  );
  expect(emptyDeck.s.players.A.deck).toHaveLength(0);
});

test("Pupitar Jet Headbutt deals 20 real attack damage to one chosen own bench and respects Tera protection", () => {
  const ownNormal = basic("ally-normal", { hp: 100 });
  const ownTera = basic("ally-tera", { hp: 100, ruleTags: ["tera"] });
  const g = testGame(
    [larvitar, ownNormal, ownTera, pupitar, special, F],
    [...opening, evolve(pupitar, 0), attach(special), hit("E1739"), host(0)],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(6);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
  expect(g.s.players.A.bench[1]!.damageCounters).toBe(0);

  const gTera = testGame(
    [larvitar, ownTera, pupitar, special],
    [...opening, evolve(pupitar, 0), attach(special), hit("E1739"), host(0)],
    { bench: { A: [1] } },
  );
  expect(gTera.s.players.A.bench[0]!.damageCounters).toBe(0);
});

test("Golduck (11418) Water Rescue recovers up to 4 Pokémon and Golduck (19995) Hydro Pump scales with Water energy", () => {
  const discardTwo: CardDefinition = {
    ...identity("discard-two-cards"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "pay_discard_cost", count: 2 }],
  };
  const g1 = testGame(
    [psyduck, golduck151, discardTwo, psyduck, mistyPsyduck, water],
    [
      ...opening,
      evolve(golduck151, 0),
      attach(water),
      play(discardTwo),
      pick(2),
      hit("E2262"),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  );
  expect(g1.s.players.A.discard).toHaveLength(1);
  expect(g1.s.players.A.hand.length).toBeGreaterThanOrEqual(5);

  const g2 = testGame(
    [psyduck, golduckDamp, water, doubleEnergy],
    [attach(water), pass, pass, evolve(golduckDamp, 0), attach(doubleEnergy), hit("E0245")],
  );
  expect(g2.s.players.B.active!.damageCounters).toBe(8);
});
