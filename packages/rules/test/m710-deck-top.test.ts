import { expect, test } from "vitest";
import { fitsCardSelection, readMatch } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  G,
  L,
  check,
  dummy,
  hit,
  notPlayable,
  opt,
  pass,
  pick,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import { draw, opening, pad, paired, prize, promote, secret } from "./m710-fixture.js";

const kit = source("GC-001613"),
  hassel = source("GC-001534");
const inspect = (n: number) =>
  prompt((p, g) => {
    expect(p).toMatchObject({ zone: "deck", min: 0, max: 0 });
    expect(p.candidates?.map((c) => c.print)).toEqual(
      g.s.players.A.deck.slice(0, n).map((id) => g.s.instances[id]!.printId),
    );
    for (const o of observers.slice(1)) {
      const v = readMatch(g.s, o, g.scripts);
      expect(v).toMatchObject({ prompt: null, viewing: null });
      expect(JSON.stringify(v)).not.toContain("searchRef");
    }
    return { kind: "select_cards", cards: [] };
  });
test("Kit shows three, then allows the owner to arrange those same three on top", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, kit, G, L], 14), ...secret(swap), hassel],
    steps: [
      play(kit),
      inspect(3),
      opt(0),
      prompt((p) => {
        expect(p.candidates).toHaveLength(3);
        return { kind: "choose_order", order: [2, 0, 1] };
      }),
    ],
  }));
  expect(g.s.players.A.deck.slice(0, 4)).toEqual(["A:16", "A:14", "A:15", "A:17"]);
  expect(g.s.random.requests).toBe(3);
});
test("Kit's other branch shuffles just the inspected packet and puts it at the bottom", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, kit, G, L], 14), ...secret(swap), hassel],
    steps: [play(kit), inspect(3), opt(1)],
    tape: [[1, 2, 0]],
  }));
  expect(g.s.players.A.deck.slice(-3)).toEqual(["A:15", "A:16", "A:14"]);
  expect(g.s.players.A.deck.slice(0, 2)).toEqual(["A:17", "A:18"]);
  expect(g.s.events.some((e) => e.type === "deckSubsetShuffled")).toBe(true);
  expect(g.s.random.requests).toBe(4);
});
test.each([1, 2, 3])("Kit inspects only the available %i cards", (n) => {
  const thin = draw(46 - n);
  const g = testGame(
    [dummy, kit, thin],
    [
      play(thin),
      play(kit),
      inspect(n),
      opt(0),
      { decide: ["A", { kind: "choose_order", order: order(n).reverse() }] },
    ],
  );
  expect(g.s.players.A.deck).toEqual(order(n).map((i) => "A:" + (59 - i)));
});

const weak = basic("former active", { hp: 10 });
const loss = [pass, hit("hit"), prize("B"), promote("A")];
test.each([1, 3])(
  "Hassel takes %i private cards out of eight then shuffles the entire remainder",
  (n) => {
    const g = paired((swap) => ({
      A: [...pad([weak, dummy, hassel, G, L]), ...secret(swap)],
      bench: { A: [1] },
      steps: [
        ...loss,
        play(hassel),
        inspect(8),
        prompt((p) => {
          expect(p.options).toHaveLength(8);
          expect(p).toMatchObject({ min: 1, max: 3 });
          expect(fitsCardSelection(p, [])).toBe(false);
          return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
        }),
      ],
      tape: [order(45 - n).reverse()],
    }));
    expect(g.s.players.A.hand.slice(-n)).toEqual(order(n).map((i) => "A:" + (15 + i)));
    expect(g.s.players.A.deck[0]).toBe("A:59");
    expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(false);
  },
);
test("Hassel is unavailable without a recent loss or with a stale loss", () => {
  testGame([dummy, hassel], [...opening, notPlayable(hassel)]);
  testGame([weak, dummy, hassel], [...loss, ...opening, notPlayable(hassel)], {
    bench: { A: [1] },
  });
});
test("a KO from Poison during Pokémon Checkup does not qualify for Hassel", () => {
  const counter = basic("counter", {
    attacks: [
      {
        id: "place",
        name: "place",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
      },
    ],
  });
  testGame(
    [weak, dummy, hassel],
    [pass, hit("place"), prize("B"), promote("A"), notPlayable(hassel)],
    { B: [counter], bench: { A: [1] } },
  );
});
test("Hassel handles a smaller deck and does not require a KO by attack damage", () => {
  const thin = draw(43);
  const counter = basic("counter", {
    attacks: [
      {
        id: "place",
        name: "place",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "allocate_damage_counters", zone: "board", total: 1 }],
      },
    ],
  });
  const g = testGame(
    [weak, dummy, hassel, thin],
    [
      pass,
      hit("place"),
      { decide: ["B", { kind: "allocate_counters", allocations: [1, 0] }] },
      prize("B"),
      promote("A"),
      play(thin),
      play(hassel),
      inspect(2),
      check((_, g) => expect(g.prompt("A")).toMatchObject({ min: 1, max: 2 })),
      pick(2),
    ],
    { B: [counter], bench: { A: [1] }, tape: [order(0)] },
  );
  expect(g.s.players.A.deck).toHaveLength(0);
});
