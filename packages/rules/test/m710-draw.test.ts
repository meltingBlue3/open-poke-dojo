import { expect, test } from "vitest";
import { basic, order } from "./duel.js";
import {
  G,
  L,
  check,
  drain,
  dummy,
  notPlayable,
  pass,
  pay,
  pick,
  play,
  source,
  testGame,
} from "./m71-fixture.js";
import { draw, equip, field, item, opening, pad, paired, secret } from "./m710-fixture.js";

const arianna = source("GC-001694"),
  atticus = source("GC-001421"),
  brassius = source("GC-001441"),
  katy = source("GC-001417"),
  falkner = source("GC-001443"),
  norman = source("GC-001500"),
  picnic = source("GC-001543"),
  drasna = source("GC-001634");
const rocket = basic("火箭队的先锋"),
  rocket2 = basic("火箭队的队友");
const poison = item("poison", { kind: "condition", side: "opponent", spec: { kind: "poison" } });
const ownPoison = item("self poison", {
  kind: "condition",
  side: "self",
  spec: { kind: "poison" },
});

test("Arianna counts the staged supporter correctly with a fully named board", () => {
  const g = testGame(
    [rocket, rocket2, arianna],
    [notPlayable(arianna), ...opening, play(arianna)],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.hand).toHaveLength(8);
  const more = draw(2);
  testGame([rocket, arianna, more], [...opening, play(more), notPlayable(arianna)]);
});
test.each([true, false])(
  "a non-Rocket in either slot limits Arianna to five, active=%s",
  (active) => {
    const cost = pay(2);
    const g = testGame(
      [active ? dummy : rocket, active ? rocket : dummy, arianna, cost],
      [...opening, notPlayable(arianna), play(cost), pick(2), play(arianna)],
      { bench: { A: [1] } },
    );
    expect(g.s.players.A.hand).toHaveLength(5);
  },
);
test("Atticus checks only the opposing active's Poison and shuffles before drawing seven", () => {
  const g = paired((swap) => ({
    A: [dummy, atticus, G, L, ownPoison, poison, ...secret(swap).slice(0, 1)],
    steps: [
      ...opening,
      notPlayable(atticus),
      play(ownPoison),
      notPlayable(atticus),
      play(poison),
      play(atticus),
    ],
    tape: [order(50).reverse()],
  }));
  expect(g.s.players.A.hand).toHaveLength(7);
  expect(g.s.players.A.discard).toContain("A:1");
});
test("Brassius draws the number actually returned plus one without counting the supporter", () => {
  const g = paired((swap) => ({
    A: [dummy, brassius, G, L, ...secret(swap)],
    steps: [...opening, play(brassius)],
    tape: [order(52).reverse()],
  }));
  expect(g.s.players.A.hand).toHaveLength(8);
  expect(g.s.players.A.hand).not.toContain("A:1");
  expect(g.s.players.A.hand[0]).toBe("A:14");
});
test.each([brassius, katy, drasna])(
  "$name can shuffle a nonempty deck from an empty hand",
  (card) => {
    const cost = pay(6);
    const g = testGame([dummy, card, cost], [...opening, play(cost), pick(6), play(card)], {
      tape: [order(45).reverse(), ...(card === drasna ? [false] : [])],
    });
    expect(g.s.players.A.hand[0]).toBe("A:59");
    expect(g.s.players.A.hand).toHaveLength(card === brassius ? 1 : card === katy ? 8 : 3);
    expect(g.s.current).toBe(card === katy ? "B" : "A");
  },
);
test.each([brassius, katy, drasna, atticus, source("GC-001652"), source("GC-001583")])(
  "$name is unavailable when it is the last card in hand and deck",
  (card) => {
    const thin = item(
      "last card",
      { kind: "draw_cards", count: 44 },
      { kind: "move_hand", count: "all", destination: "discard" },
      { kind: "draw_cards", count: 1 },
    );
    testGame(
      [...pad([dummy, thin, poison], 59), card],
      [
        ...opening,
        play(poison),
        play(thin),
        check((s) => {
          expect(s.players.A.hand).toEqual(["A:59"]);
          expect(s.players.A.deck).toHaveLength(0);
        }),
        notPlayable(card),
      ],
    );
  },
);
test("Katy immediately closes the turn, including normal turn-end tool disposal", () => {
  const turbo = source("GC-001462");
  const g = paired((swap) => ({
    A: [dummy, katy, G, L, ...secret(swap), turbo],
    steps: [...opening, equip(turbo), play(katy)],
    tape: [order(51).reverse()],
  }));
  expect(g.s.players.A.discard).toContain("A:6");
  expect(g.s.players.A.hand).toHaveLength(8);
  expect(g.s.current).toBe("B");
  expect(g.s.turn).toBe(4);
});

test.each(["own", "opponent", "none"])(
  "Falkner's bonus depends on Stadium ownership: %s",
  (owner) => {
    const beach = source("GC-001469");
    const g = testGame(
      [dummy, falkner, beach],
      [
        ...(owner === "own" ? [field(beach)] : []),
        pass,
        ...(owner === "opponent" ? [field(beach)] : []),
        pass,
        play(falkner),
      ],
      { B: [dummy, beach] },
    );
    expect(g.s.players.A.deck).toHaveLength(owner === "own" ? 41 : 43);
  },
);
test.each(["ex", "EX", "none"] as const)(
  "Norman checks ex only on the opposing active: %s",
  (tag) => {
    const ex = basic("power ex", { ruleTags: ["ex"] }),
      other = basic("other", { ruleTags: tag === "none" ? [] : [tag] });
    const g = testGame([dummy, norman], [...opening, play(norman)], {
      B: [other, ex],
      bench: { B: [1] },
    });
    expect(g.s.players.A.deck).toHaveLength(tag === "ex" ? 41 : 43);
  },
);
test.each([false, true])("Picnicker draws four on heads, two otherwise (%s)", (heads) => {
  const g = testGame([dummy, picnic], [...opening, play(picnic)], { tape: [heads] });
  expect(g.s.players.A.deck).toHaveLength(heads ? 41 : 43);
});
test.each([false, true])("Drasna shuffles before flipping, heads=%s", (heads) => {
  const g = paired((swap) => ({
    A: [dummy, drasna, G, L, ...secret(swap)],
    steps: [...opening, play(drasna)],
    tape: [order(52).reverse(), heads],
  }));
  expect(g.s.players.A.hand).toHaveLength(heads ? 8 : 3);
  expect(g.s.players.A.hand[0]).toBe("A:14");
});
test.each([arianna, norman, picnic, falkner])("$name cannot draw from an empty deck", (card) => {
  const empty = drain("self");
  testGame([rocket, card, empty], [...opening, play(empty), notPlayable(card)]);
});
test("drawing bonuses are partial when only one card is left, and spend the supporter use", () => {
  const thin = draw(44);
  const g = testGame(
    [dummy, norman, picnic, thin],
    [...opening, play(thin), play(norman), notPlayable(picnic)],
    { B: [basic("ex", { ruleTags: ["ex"] })] },
  );
  expect(g.s.players.A.deck).toHaveLength(0);
  expect(g.s.players.A.supporterUsed).toBe(true);
});
