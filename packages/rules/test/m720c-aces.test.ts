import { expect, test } from "vitest";
import { definition, queryEffectiveMaxHP, type RuleTag } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, order } from "./duel.js";
import {
  check,
  dummy,
  G,
  hit,
  notPlayable,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { equip, field, item, pad, paired, secret } from "./m710-fixture.js";

const cape = source("GC-001526"),
  belt = source("GC-001528"),
  ball = source("GC-001521"),
  drum = source("GC-001516"),
  laser = source("GC-001568"),
  trolley = source("GC-001620"),
  rod = source("GC-001649"),
  jammer = source("GC-001592");

test("Hero's Cape applies to the attached host only and is removed by tool suppression", () => {
  testGame(
    [basic("host"), basic("other"), cape, jammer],
    [
      equip(cape, 1),
      check((s, g) => {
        const pos = rulesPosition(s, g.scripts);
        expect(queryEffectiveMaxHP(pos, s.players.A.active!)).toBe(100);
        expect(queryEffectiveMaxHP(pos, s.players.A.bench[0]!)).toBe(200);
      }),
      field(jammer),
      check((s, g) => {
        expect(queryEffectiveMaxHP(rulesPosition(s, g.scripts), s.players.A.bench[0]!)).toBe(100);
      }),
    ],
    { bench: { A: [1] } },
  );
});

test.each([
  [["ex"], false, 15],
  [["ex"], true, 10],
  [["EX"], false, 10],
  [[], false, 10],
] as [RuleTag[], boolean, number][])(
  "Maximum Belt damage applies to Active ex only (%j, suppressed=%s)",
  (tags, suppressed, damage) => {
    const a = basic("attacker", {
      attacks: [
        {
          id: "shot",
          name: "shot",
          cost: [],
          damage: 100,
          targets: { benchDamage: 30, all: true },
        },
      ],
    });
    const g = testGame(
      [a, belt, jammer],
      [equip(belt), ...(suppressed ? [field(jammer)] : []), hit("shot")],
      {
        B: [
          basic("active", { hp: 500, ruleTags: tags }),
          basic("bench", { hp: 500, ruleTags: ["ex"] }),
        ],
        bench: { B: [1] },
      },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(damage);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(3);
  },
);

test("Master Ball deck search can fail-to-find without leaking swapped hidden identities", () => {
  paired((swap) => ({
    A: [...pad([dummy, ball], 14), basic("private candidate"), ...secret(swap)],
    steps: [
      play(ball),
      prompt((p) => {
        expect([p.min, p.max, p.options.length]).toEqual([0, 1, 1]);
        return { kind: "select_cards", cards: [] };
      }),
    ],
    tape: [order(46)],
  }));
});

test("Master Ball reveals an Evolution Pokémon, then shuffles", () => {
  const target = basic("evolution", { basic: false, stage: "stage1", evolvesFrom: "basic" });
  const g = testGame([...pad([dummy, ball], 14), target, G], [play(ball), pick()], {
    tape: [order(45)],
  });
  expect(
    g.s.players.A.hand.some((id) => definition(g.s, id).gameplayId === target.gameplayId),
  ).toBe(true);
  expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(true);
});

test("Awakening Drum counts only own Ancient Pokémon and may not be declared at zero", () => {
  const ancient = basic("ancient", { ruleTags: ["ancient"] });
  testGame([dummy, drum], [notPlayable(drum)], { B: [ancient] });
  paired((swap) => ({
    A: [
      ...pad([ancient, basic("normal"), basic("ancient2", { ruleTags: ["ancient"] }), drum], 14),
      ...secret(swap),
    ],
    B: [ancient],
    bench: { A: [1, 2] },
    steps: [
      check((s) => expect(s.players.A.hand).toHaveLength(5)),
      play(drum),
      check((s) => expect(s.players.A.hand).toHaveLength(6)),
    ],
  }));
});

test("Dangerous Laser applies both Special Conditions; immunity and prevention gate declaration", () => {
  const g = testGame([dummy, laser], [play(laser)]);
  expect(g.s.players.B.active!.conditions.burn?.counters).toBe(2);
  expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe("confusion");
  for (const target of [
    basic("immune", { immuneConditions: true }),
    basic("protected", { protections: { preventTrainerEffects: true } }),
  ]) {
    testGame([dummy, laser], [notPlayable(laser)], { B: [target] });
  }
  const status = item(
    "seed conditions",
    { kind: "condition", side: "opponent", spec: { kind: "burn" } },
    { kind: "condition", side: "opponent", spec: { kind: "confusion" } },
  );
  testGame([dummy, laser, status], [play(status), notPlayable(laser)]);
});

test("Precious Trolley can use all eight expanded Bench slots, but only for Basics", () => {
  const active = basic("tera", { ruleTags: ["tera", "ex"] });
  const sky = source("GC-001640");
  const basics = Array.from({ length: 8 }, (_, i) => basic("bench-" + i));
  const evolution = basic("evolution", { basic: false, stage: "stage1", evolvesFrom: "base" });
  const g = testGame(
    [...pad([active, sky, trolley], 14), evolution, ...basics],
    [
      field(sky),
      play(trolley),
      prompt((p) => {
        expect([p.min, p.max, p.options.length]).toEqual([0, 8, 8]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
    { tape: [order(38)] },
  );
  expect(g.s.players.A.bench).toHaveLength(8);
  testGame([dummy, ...basics.slice(0, 5), trolley], [notPlayable(trolley)], {
    bench: { A: [1, 2, 3, 4, 5] },
  });
});

test("Precious Trolley zero choices leave paired private deck identities hidden", () => {
  paired((swap) => ({
    A: [...pad([dummy, trolley], 14), basic("private basic"), ...secret(swap)],
    steps: [play(trolley), pick(0)],
    tape: [order(46)],
  }));
});

test("Max Rod selects a positive mixed discard subset, excluding Special Energy and Trainers", () => {
  const seed = item("seed mixed discard", { kind: "pay_discard_cost", count: 3 });
  const recover = basic("recover Pokémon");
  const g = testGame(
    [dummy, G, recover, special, rod, seed],
    [
      notPlayable(rod),
      play(seed),
      pick(3),
      play(rod),
      prompt((p) => {
        expect([p.min, p.max, p.options.length]).toEqual([1, 2, 2]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  );
  const hand = g.s.players.A.hand.map((id) => definition(g.s, id).gameplayId);
  expect(hand).toContain(G.gameplayId);
  expect(hand).toContain(recover.gameplayId);
});
