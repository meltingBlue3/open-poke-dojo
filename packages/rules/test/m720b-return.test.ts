import { readMatch, type CardDefinition } from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, order } from "./duel.js";
import * as f from "./m71-fixture.js";
import { evolve, opening } from "./m710-fixture.js";

const nuzleaf = f.source("P274.16177");
const shiftry = f.source("P275.16178");
const seedot = f.source("P273.16176");
const gossifleur = f.source("P829.18579");
const eldegoss = f.source("P830.18580");
const tool: CardDefinition = {
  ...identity("M720b ordinary tool"),
  category: "trainer",
  subtype: "pokemon_tool",
  effect: [],
  requires: "none",
};

const setup = [f.attach(f.G), ...opening, evolve(nuzleaf), ...opening, evolve(shiftry)];
const guarded = basic("protected reserve", { protections: { preventAttackEffects: true } });
const members = (g: ReturnType<typeof duel>, seat: "A" | "B", i: number) => {
  const h = g.s.players[seat].bench[i]!;
  return [...h.layers.map((l) => l.card), ...h.attachments.map((a) => a.card)];
};

test("Shiftry keeps exactly three opponent benched hosts, returns all other unprotected layers and attachments, and shuffles once", () => {
  const base = basic("rival basic");
  const stage = basic("rival stage", { basic: false, stage: "stage1", evolvesFrom: base.name });
  const B = [
    f.dummy,
    base,
    basic("returned reserve"),
    ...[1, 2, 3].map((i) => basic("kept " + i)),
    tool,
    ...Array<CardDefinition>(6).fill(f.G),
    f.G,
    stage,
  ];
  const g = duel({
    A: [seedot, nuzleaf, shiftry, f.G],
    B,
    bench: { B: [1, 2, 3, 4, 5] },
    tape: [order(50).reverse()],
  });
  g.act({ kind: "attach", card: g.hand(f.cardIndex(g, f.G)), target: 0 });
  g.act({ kind: "pass" });
  g.act({ kind: "tool", card: g.hand(f.cardIndex(g, tool)), target: 1 });
  g.act({ kind: "attach", card: g.hand(f.cardIndex(g, f.G)), target: 1 });
  g.act({ kind: "pass" });
  g.act({ kind: "evolve", card: g.hand(f.cardIndex(g, nuzleaf)), target: 0 });
  g.act({ kind: "pass" });
  g.act({ kind: "evolve", card: g.hand(f.cardIndex(g, stage)), target: 1 });
  g.act({ kind: "pass" });
  g.act({ kind: "evolve", card: g.hand(f.cardIndex(g, shiftry)), target: 0 });
  const before = g.s.players.B;
  const removed = [...members(g, "B", 0), ...members(g, "B", 1)];
  expect(removed).toHaveLength(5);
  g.act({ kind: "attack", attack: "E1405" });
  const p = g.prompt("A");
  expect(p).toMatchObject({ min: 3, max: 3 });
  expect(p.options).toHaveLength(5);
  g.audit();
  g.decide("A", { kind: "select_cards", cards: p.options.slice(2).map(String) });
  const after = g.s.players.B;
  expect(after.bench.map((h) => h.id)).toEqual(before.bench.slice(2).map((h) => h.id));
  expect(after.deckEpoch).toBe(before.deckEpoch + 1);
  expect(after.discard).toEqual([]);
  expect([after.hand.at(-1), ...after.deck]).toEqual([...before.deck, ...removed].reverse());
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toEqual([
    { type: "deckShuffled", seat: "B" },
  ]);
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(false);
  g.audit();
});

test.each([0, 3, 4, 5])("Shiftry checks each unselected host for protection; %i reserves", (n) => {
  const bench = [guarded, ...[1, 2, 3, 4].map((i) => basic("reserve " + i))].slice(0, n);
  const g = f.testGame(
    [seedot, nuzleaf, shiftry, f.G],
    [
      ...setup,
      f.hit("E1405"),
      ...(n > 3
        ? [f.prompt((p) => ({ kind: "select_cards", cards: p.options.slice(-3).map(String) }))]
        : []),
    ],
    {
      B: [f.dummy, ...bench],
      bench: { B: bench.map((_, i) => i + 1) },
      tape: n === 5 ? [order(46)] : [],
    },
  );
  expect(g.s.players.B.bench).toHaveLength(Math.min(n, 4));
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(n === 5 ? 1 : 0);
  expect(g.s.events.filter((e) => e.type === "effectBlocked")).toHaveLength(n > 3 ? 1 : 0);
});

test.each([true, false])(
  "Shiftry checks the full group before removing the protection source (source first=%s)",
  (first) => {
    const toedscool = f.source("P0948.13058");
    const toedscruel = f.source("Y1330");
    const wiglett = f.source("P0960.13060");
    const g = duel({
      A: [seedot, nuzleaf, shiftry, f.G],
      B: [
        f.dummy,
        f.source("P627.18733"),
        f.source("P0063.17450"),
        f.source("P0976.15628"),
        toedscool,
        wiglett,
        ...Array<CardDefinition>(8).fill(f.G),
        toedscruel,
      ],
      bench: { B: first ? [1, 2, 3, 4, 5] : [1, 2, 3, 5, 4] },
      tape: [order(47)],
    });
    const hand = (card: CardDefinition) => g.hand(f.cardIndex(g, card));
    g.act({ kind: "attach", card: hand(f.G), target: 0 });
    g.act({ kind: "pass" });
    g.act({ kind: "attach", card: hand(f.G), target: first ? 5 : 4 });
    g.act({ kind: "pass" });
    g.act({ kind: "evolve", card: hand(nuzleaf), target: 0 });
    g.act({ kind: "pass" });
    g.act({ kind: "evolve", card: hand(toedscruel), target: first ? 4 : 5 });
    g.act({ kind: "pass" });
    g.act({ kind: "evolve", card: hand(shiftry), target: 0 });
    const protectedGroup = members(g, "B", first ? 4 : 3);
    g.act({ kind: "attack", attack: "E1405" });
    const p = g.prompt("A");
    expect(p).toMatchObject({ seat: "A", targetSeat: "B", zone: "bench", exact: 3 });
    g.audit();
    g.decide("A", { kind: "select_cards", cards: p.options.slice(0, 3).map(String) });
    expect(g.s.players.B.bench).toHaveLength(4);
    expect(members(g, "B", 3)).toEqual(protectedGroup);
    expect(g.s.events.filter((e) => e.type === "effectBlocked")).toHaveLength(1);
    expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
    g.audit();
  },
);

test("Shiftry Energy Loop resolves 140 damage, then returns one own Energy to hand", () => {
  const g = f.testGame(
    [seedot, nuzleaf, shiftry, f.G, f.G],
    [
      f.attach(f.G),
      ...opening,
      evolve(nuzleaf),
      f.attach(f.G),
      ...opening,
      evolve(shiftry),
      f.hit("E1298"),
      f.pick(),
    ],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(14);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
  expect(g.s.players.A.hand).toContain("A:3");
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(0);
});

function pendingSearch(take: number) {
  const g = duel({
    A: [gossifleur, eldegoss, f.G, tool, f.dummy],
    B: [f.dummy],
    bench: { A: [4] },
    tape: [order(49 - take)],
  });
  g.act({ kind: "attach", card: g.hand(f.cardIndex(g, f.G)), target: 0 });
  g.act({ kind: "tool", card: g.hand(f.cardIndex(g, tool)), target: 0 });
  g.act({ kind: "pass" });
  g.act({ kind: "pass" });
  g.act({ kind: "evolve", card: g.hand(f.cardIndex(g, eldegoss)), target: 0 });
  const before = g.s.players.A;
  const host = before.active!;
  const group = [...host.layers.map((l) => l.card), ...host.attachments.map((a) => a.card)];
  g.act({ kind: "attack", attack: "E1935" });
  expect(g.s.players.A.deck).toEqual([...before.deck, ...group]);
  expect(g.s.players.A.deckEpoch).toBe(before.deckEpoch);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(0);
  const prompt = g.prompt("A");
  expect(prompt).toMatchObject({ min: 0, max: 3, zone: "deck" });
  expect(prompt.options).toHaveLength(before.deck.length + group.length);
  for (const observer of observers.slice(1))
    expect(readMatch(g.s, observer, g.scripts)).toMatchObject({
      prompt: null,
      viewing: null,
      promptMeta: null,
    });
  g.audit();
  return { g, before, group, prompt };
}

test.each([0, 1, 2, 3])(
  "Eldegoss privately chooses %i after returning its own full active group, then shuffles once",
  (take) => {
    const { g, before, group, prompt } = pendingSearch(take);
    g.decide("A", {
      kind: "select_cards",
      cards: take ? prompt.options.slice(-take).map(String) : [],
    });
    const selected = take ? group.slice(-take) : [];
    expect(g.s.players.A.hand).toEqual([...before.hand, ...selected]);
    expect(g.s.players.A.deck).toEqual([
      ...before.deck,
      ...group.filter((c) => !selected.includes(c)),
    ]);
    expect(g.s.players.A.deckEpoch).toBe(before.deckEpoch + 1);
    expect(g.s.events.filter((e) => e.type === "deckShuffled")).toEqual([
      { type: "deckShuffled", seat: "A" },
    ]);
    expect(g.s.events.some((e) => e.type === "knockout" || e.type === "cardsDiscarded")).toBe(
      false,
    );
    g.audit();
    if (!g.s.players.A.active) g.decide("A", { kind: "promote", bench: 0 });
    expect(g.s.players.A.active!.layers[0]!.card).toBe("A:4");
    g.audit();
  },
);

test("Eldegoss Leafage deals 50 without the search or shuffle", () => {
  const g = f.testGame(
    [gossifleur, eldegoss, f.G],
    [f.attach(f.G), ...opening, evolve(eldegoss), f.hit("D1828")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(5);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(0);
});

test("Eldegoss's particular searched card is hidden from rival, spectator and public replay", () => {
  function search(offset: number) {
    const { g, group, prompt } = pendingSearch(1);
    g.decide("A", {
      kind: "select_cards",
      cards: [String(prompt.options.at(offset - group.length))],
    });
    expect(g.s.players.A.hand.at(-1)).toBe(group[offset]);
    if (!g.s.players.A.active) g.decide("A", { kind: "promote", bench: 0 });
    g.audit();
    return observers.map((o) => readMatch(g.s, o, g.scripts));
  }
  const [owner, ...otherViews] = search(0);
  const [alternate, ...alternateViews] = search(2);
  expect(owner).not.toEqual(alternate);
  expect(otherViews).toEqual(alternateViews);
});

test("Eldegoss returning the sole Active finishes its effect and loses from an empty field", () => {
  const g = f.testGame(
    [gossifleur, eldegoss, f.G],
    [f.attach(f.G), ...opening, evolve(eldegoss), f.hit("E1935"), f.pick(0)],
    { tape: [order(48)] },
  );
  expect(g.s.players.A.active).toBeNull();
  expect(g.s.players.A.deck).toEqual(expect.arrayContaining(["A:0", "A:1", "A:2"]));
  expect(g.s.result).toMatchObject({ winner: "B", reason: "ordinary" });
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toEqual([
    { type: "deckShuffled", seat: "A" },
  ]);
});
