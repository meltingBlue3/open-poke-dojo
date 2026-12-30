import { expect, test } from "vitest";
import { Energy, queryEffectiveMaxHP, type Action } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic } from "./duel.js";
import type { ScenarioGame } from "./table-scenarios.js";
import {
  attach,
  cardIndex,
  check,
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
import { equip, evolve, opening, pad, paired, secret } from "./m710-fixture.js";

const venusaur = source("GC-001364");
const blastoise = source("GC-001367");
const garchomp = source("GC-001473");
const cynthia = source("GC-001665");
const water = source("GC-001786");
const ivysaur = source("GC-000004");
const wartortle = source("GC-000026");
const gabite = source("GC-000822");
const cynthiaGabite = source("GC-000100");
const ability = (slot: string, target = 0): { act: Action } => ({
  act: { kind: "ability", slot, target },
});

test("Venusaur evolves from its real legal chain and heals 60 only while active, once per turn, then inflicts both conditions", () => {
  const g = testGame(
    [source("GC-000001"), ivysaur, venusaur, G, G, G],
    [
      attach(G),
      pass,
      hit("hit"),
      evolve(ivysaur),
      attach(G),
      pass,
      hit("hit"),
      evolve(venusaur),
      attach(G),
      ability("F0132"),
      host(),
      check((s, g) => {
        expect(s.players.A.active!.damageCounters).toBe(0);
        expect(g.actions()).not.toContainEqual(ability("F0132").act);
      }),
      hit("E0397"),
    ],
  );
  expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe("confusion");
  expect(g.s.players.B.active!.conditions.poison).toBeTruthy();
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});

test.each([0, 1, 2])(
  "Twin Cannon accepts %i of at most two basic Water, not other or special energies",
  (n) => {
    const g = paired((swap) => ({
      A: [
        ...pad(
          [source("GC-000024"), wartortle, blastoise, water, water, water, water, G, special],
          13,
        ),
        ...secret(swap),
      ],
      steps: [
        attach(water),
        pass,
        hit("hit"),
        evolve(wartortle),
        attach(water),
        pass,
        hit("hit"),
        evolve(blastoise),
        hit("E0406"),
        prompt((p) => {
          expect(p).toMatchObject({ min: 0, max: 2, zone: "hand" });
          expect(p.options).toHaveLength(2);
          return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
        }),
        hit("hit"),
      ],
    }));
    expect(g.s.players.B.active!.damageCounters).toBe(n * 14);
    expect(g.s.players.A.active!.damageCounters).toBe(2);
    expect(g.s.players.A.discard).toHaveLength(n);
  },
);

test("Hydro Lander selects one to three public basic Fighting and distributes freely to bench, never active", () => {
  const payment = pay(2);
  const g = paired((swap) => ({
    A: [
      ...pad([source("GC-000821"), dummy, dummy, gabite, garchomp, F, payment], 13),
      F,
      F,
      ...secret(swap),
    ],
    bench: { A: [1, 2] },
    steps: [
      attach(F),
      ...opening,
      evolve(gabite),
      play(payment),
      pick(2),
      ...opening,
      evolve(garchomp),
      hit("E0476"),
      prompt((p) => {
        expect(p).toMatchObject({ zone: "discard", min: 1, max: 2 });
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_target", target: String(p.options[0]) };
      }),
      host(1),
    ],
  }));
  expect(g.s.players.B.active!.damageCounters).toBe(16);
  expect(g.s.players.A.bench.map((h) => h.attachments.length)).toEqual([1, 1]);
  expect(g.s.players.A.active!.attachments.length).toBe(1);
});

test("Hydro Lander still hits for 160 with no Fighting discard or bench", () => {
  const g = testGame(
    [source("GC-000821"), gabite, garchomp, F],
    [attach(F), ...opening, evolve(gabite), ...opening, evolve(garchomp), hit("E0476")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});

test("Cynthia's real chain retains +70 HP from Power Weight and can decline draw before discarding all energy", () => {
  const weight = source("GC-001686");
  const g = testGame(
    [source("GC-000099"), cynthiaGabite, cynthia, weight, F, F],
    [
      equip(weight),
      attach(F),
      ...opening,
      evolve(cynthiaGabite),
      attach(F),
      ...opening,
      evolve(cynthia),
      check((s, g) =>
        expect(queryEffectiveMaxHP(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(400),
      ),
      hit("E0532"),
      opt(0),
      pass,
      hit("E0560"),
    ],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(36);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});

test("Sonic Dive computes Double Turbo damage before discarding its two energy units", () => {
  const turbo = source("GC-001876");
  const hitTarget = basic("bench defender", {
    hp: 400,
    weakness: { attribute: Energy.Water, factor: 2 },
  });
  const g = testGame(
    [source("GC-000821"), gabite, garchomp, turbo],
    [
      attach(turbo),
      ...opening,
      evolve(gabite),
      ...opening,
      evolve(garchomp),
      hit("E0554"),
      host(1),
      pick(1),
    ],
    { B: [dummy, hitTarget], bench: { B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(10);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
});

test("Hydro Lander caps four eligible discard cards to three and permits the same bench host for all", () => {
  const payment = pay(4);
  const g = testGame(
    [...pad([source("GC-000821"), dummy, gabite, garchomp, F, F, payment], 13), F, F, F],
    [
      attach(F),
      ...opening,
      evolve(gabite),
      ...opening,
      evolve(garchomp),
      play(payment),
      pick(4),
      hit("E0476"),
      prompt((p) => {
        expect(p).toMatchObject({ min: 1, max: 3 });
        expect(p.options).toHaveLength(4);
        return { kind: "select_cards", cards: p.options.slice(0, 3).map(String) };
      }),
      host(),
      host(),
      host(),
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.bench[0]!.attachments.length).toBe(3);
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});

test("Wartortle recovers one to three revealed basic Water, never Fighting or special energy", () => {
  const payment = pay(3);
  const g = testGame(
    [source("GC-000024"), wartortle, water, water, F, special, payment],
    [
      attach(water),
      play(payment),
      pick(3),
      ...opening,
      evolve(wartortle),
      hit("E0709"),
      prompt((p) => {
        expect(p).toMatchObject({ zone: "discard", min: 1, max: 1 });
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  );
  expect(g.s.players.A.discard).toHaveLength(3);
  expect(g.s.players.A.hand).toContain("A:3");
});

test("Cynthia's Gabite searches only a named Cynthia Pokémon, reveals the result, and cannot repeat", () => {
  const g = testGame(
    [...pad([source("GC-000099"), cynthiaGabite, F], 15), cynthia, dummy],
    [
      ...opening,
      evolve(cynthiaGabite),
      ability("F0200"),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        expect(p).toMatchObject({ zone: "deck", min: 0, max: 1 });
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      check((s, g) => {
        expect(s.players.A.hand).toContain("A:15");
        expect(g.actions()).not.toContainEqual(ability("F0200").act);
      }),
    ],
    { tape: [Array.from({ length: 44 }, (_, i) => i)] },
  );
  expect(
    g.s.events.flatMap((event) => (event.type === "cardsRevealed" ? event.cards : [])),
  ).toContain("A:15");
});

const candy = source("GC-001865");
const candyEvolve = (card: typeof venusaur) => ({
  handAct: (h: (index: number) => string, g: ScenarioGame): Action => ({
    kind: "evolve",
    target: 0,
    card: h(cardIndex(g, card)),
    candy: h(cardIndex(g, candy)),
  }),
});
test.each([
  [source("GC-000001"), venusaur],
  [source("GC-000024"), blastoise],
  [source("GC-000821"), garchomp],
  [source("GC-000099"), cynthia],
])("Rare Candy evolves actual $name line", (base, ex) => {
  const g = testGame([base, ex, candy], [...opening, candyEvolve(ex)]);
  expect(g.s.players.A.active!.layers).toHaveLength(2);
  expect(g.s.players.A.active!.layers[1]?.card).toBe("A:1");
  expect(g.s.players.A.discard).toContain("A:2");
});
test.each([
  [source("GC-000821"), cynthia],
  [source("GC-000099"), garchomp],
])("Rare Candy cannot cross named and ordinary Garchomp families", (base, ex) => {
  testGame(
    [base, ex, candy],
    [
      ...opening,
      check((_, g) => {
        const action = candyEvolve(ex).handAct(g.hand, g);
        expect(g.actions()).not.toContainEqual(action);
        expect(g.rejected(action)).toBe("rejected");
      }),
    ],
  );
});
