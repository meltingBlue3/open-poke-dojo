import { expect, test } from "vitest";
import { Energy, type CardInstanceId, type CardDefinition } from "@open-poke-dojo/engine";
import { order, identity } from "./duel.js";
import * as f from "./m71-fixture.js";
import { evolve, opening, pad, paired } from "./m710-fixture.js";
const mon = (id: string) => {
  const d = f.source(id);
  if (d.category !== "pokemon") throw Error("expected pokemon");
  return d;
};
const gold: CardDefinition = {
  ...identity("four unit Energy"),
  category: "energy",
  basic: false,
  energyProfile: { units: Array.from({ length: 4 }, () => Object.values(Energy)) },
};
const fish = mon("P0978.11868"),
  weasel = mon("P419.12685"),
  dun = mon("P0982.13262"),
  bell = mon("P358.17363"),
  abra = mon("P0063.17450"),
  syl = mon("P700.17464"),
  blimp = mon("P426.21881"),
  bat = mon("P528.22823"),
  oct = mon("P224.21111"),
  king = mon("P199.19369");
const cyclone = f.source("Y1470"),
  water = f.source("Y459");
const hit = (c: typeof fish, i = 0) => f.hit(c.attacks[i]!.id);
const from = (id: string) => f.source(id);

test.each([0, 2])("Tatsugiri chooses up to two basic Water for one basic host: %i", (n) => {
  const g = f.testGame(
    [...pad([fish, f.dummy, gold], 14), water, water],
    [f.attach(gold), hit(fish), f.pick(n), ...(n ? [f.host(1)] : [])],
    { bench: { A: [1] }, tape: [order(46 - n)] },
  );
  expect(g.s.players.A.bench[0]!.attachments.length).toBe(n);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});
test("Tatsugiri returns its physical Energy along with itself without a prize", () => {
  const g = f.testGame([fish, f.dummy, gold], [f.attach(gold), hit(fish, 1)], {
    bench: { A: [1] },
  });
  expect(g.s.players.A.hand).toEqual(expect.arrayContaining(["A:0", "A:2"]));
  expect(g.s.players.B.active!.damageCounters).toBe(3);
  expect(g.s.pendingPrizes).toEqual([]);
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(false);
});
test.each([true, false])(
  "Floatzel's coin applies to the opposing Active group only: %s",
  (face) => {
    const g = f.testGame(
      [from("P418.12684"), weasel, gold],
      [f.attach(gold), f.pass, f.attach(f.G), f.pass, evolve(weasel), hit(weasel)],
      { B: [f.dummy, f.dummy, f.G], bench: { B: [1] }, tape: [face] },
    );
    expect(g.s.players.B.hand.includes("B:0" as CardInstanceId)).toBe(face);
    expect(g.s.players.B.hand.includes("B:2" as CardInstanceId)).toBe(face);
    expect(g.s.events.some((e) => e.type === "knockout")).toBe(false);
  },
);
test("Dudunsparce inflicts Paralysis and shuffles both layers and Energy once", () => {
  const g = f.testGame(
    [from("P206.16327"), dun, gold, f.dummy],
    [f.attach(gold), ...opening, evolve(dun), hit(dun, 1)],
    { bench: { A: [3] }, tape: [order(48)] },
  );
  expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe("paralysis");
  expect(g.s.players.B.active!.damageCounters).toBe(10);
  expect(g.s.players.A.deck).toEqual(expect.arrayContaining(["A:0", "A:1", "A:2"]));
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});
test.each([false, true])("Chimecho shuffles only a chosen own Bench group; empty=%s", (empty) => {
  const g = f.testGame(
    [bell, gold, f.dummy],
    [f.attach(gold), hit(bell, 1), ...(empty ? [] : [f.host()])],
    { bench: { A: empty ? [] : [2] }, tape: empty ? [] : [order(47)] },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(empty ? 0 : 1);
  expect(g.s.players.A.bench.length).toBe(0);
});
test("Abra's manual shuffle is active-only, with attached cards and no prize", () => {
  const use = { kind: "ability", slot: abra.abilities[0]!.id, target: 0 } as const;
  const g = f.testGame([abra, f.dummy, gold], [f.attach(gold), { act: use }], {
    bench: { A: [1] },
    tape: [order(48)],
  });
  expect(g.s.players.A.deck).toEqual(expect.arrayContaining(["A:0", "A:2"]));
  expect(g.s.pendingPrizes).toEqual([]);
  const bench = f.testGame([f.dummy, abra], [], { bench: { A: [1] } });
  expect(bench.actions().some((a) => a.kind === "ability")).toBe(false);
});
test.each([true, false])(
  "Sylveon returns only the opponent's chosen Benched group on heads=%s",
  (face) => {
    const g = f.testGame(
      [from("P133.14095"), syl, gold],
      [
        f.attach(gold),
        f.pass,
        f.attach(f.G, 1),
        f.pass,
        evolve(syl),
        hit(syl),
        ...(face ? [f.host()] : []),
      ],
      { B: [f.dummy, f.dummy, f.G], bench: { B: [1] }, tape: face ? [true, order(48)] : [false] },
    );
    expect(g.s.players.B.bench.length).toBe(face ? 0 : 1);
    expect(g.s.players.B.deck.includes("B:1" as CardInstanceId)).toBe(face);
    expect(g.s.players.B.deck.includes("B:2" as CardInstanceId)).toBe(face);
  },
);
test("ACE SPEC Scoop Up Cyclone returns evolution, Basic and attached card", () => {
  const g = f.testGame(
    [f.dummy, from("P425.21880"), blimp, gold, cyclone],
    [f.attach(gold, 1), ...opening, evolve(blimp, 1), f.play(cyclone), f.host(1)],
    { bench: { A: [1] } },
  );
  expect(cyclone.ruleTags).toContain("ace_spec");
  expect(g.s.players.A.hand).toEqual(expect.arrayContaining(["A:1", "A:2", "A:3"]));
  expect(g.s.players.A.bench).toEqual([]);
});
test("Drifblim returns its own two layers after damage, without a KO", () => {
  const g = f.testGame(
    [from("P425.21880"), blimp, gold, f.dummy],
    [f.attach(gold), ...opening, evolve(blimp), hit(blimp, 1)],
    { bench: { A: [3] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(11);
  expect(g.s.players.A.hand).toEqual(expect.arrayContaining(["A:0", "A:1", "A:2"]));
  expect(g.s.pendingPrizes).toEqual([]);
});
test("Swoobat returns only the selected own Benched ally", () => {
  const g = f.testGame(
    [from("P527.22822"), bat, gold, f.dummy],
    [f.attach(gold), ...opening, evolve(bat), hit(bat), f.host()],
    { bench: { A: [3] } },
  );
  expect(g.s.players.A.hand).toContain("A:3");
  expect(g.s.players.A.active!.layers.map((l) => l.card)).toEqual(
    expect.arrayContaining(["A:0", "A:1"]),
  );
});
test.each([false, true])("Octillery: optional opposing Energy returns whole, choice=%s", (yes) => {
  const g = f.testGame(
    [from("P223.21110"), oct, gold],
    [
      f.attach(gold),
      f.pass,
      f.attach(gold),
      f.pass,
      evolve(oct),
      hit(oct),
      f.opt(Number(yes)),
      ...(yes ? [f.pick()] : []),
    ],
    { B: [f.dummy, gold] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(2);
  expect(g.s.players.B.hand.includes("B:1" as CardInstanceId)).toBe(yes);
  expect(g.s.players.B.discard).toEqual([]);
});
test.each([0, 2])("Octillery multiplies only heads before first tails: %i", (heads) => {
  const g = f.testGame(
    [from("P223.21110"), oct, gold],
    [f.attach(gold), ...opening, evolve(oct), hit(oct, 1)],
    { tape: [...Array<boolean>(heads).fill(true), false] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(heads * 9);
});
test.each([false, true])(
  "Slowking chooses two singles or one multi-unit card; multi=%s",
  (multi) => {
    const e = multi ? gold : f.G;
    const g = f.testGame(
      [from("P079.19368"), king, gold],
      [
        f.attach(gold),
        f.pass,
        f.attach(e),
        f.pass,
        evolve(king),
        f.pass,
        ...(multi ? [] : [f.attach(e)]),
        f.pass,
        hit(king),
        f.opt(1),
        f.pick(),
        ...(multi ? [] : [f.pick()]),
      ],
      { B: [f.dummy, e, e] },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(7);
    expect(g.s.players.B.active!.attachments).toEqual([]);
    expect(g.s.players.B.discard).toEqual([]);
  },
);

test("only the searching player can distinguish hidden Water counts at any waiting point", () => {
  paired((extra) => ({
    A: [...pad([fish, gold, water, f.G], 14), water, extra ? water : f.G],
    steps: [
      f.attach(gold),
      hit(fish),
      f.prompt((p) => {
        expect(p.options).toHaveLength(extra ? 2 : 1);
        return { kind: "select_cards", cards: [] };
      }),
    ],
    tape: [order(46)],
  }));
});
