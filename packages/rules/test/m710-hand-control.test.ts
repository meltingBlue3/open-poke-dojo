import { expect, test } from "vitest";
import { readMatch, type CardDefinition, type SeatId } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  G,
  L,
  check,
  drain,
  dummy,
  hit,
  notPlayable,
  pass,
  pay,
  pick,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import { item, opening, pad, paired, prize, promote, secret } from "./m710-fixture.js";

const clive = source("GC-001481"),
  ortega = source("GC-001464"),
  xerosic = source("GC-001584"),
  letter = source("GC-001569"),
  kofu = source("GC-001588"),
  archer = source("GC-001695");
const supporter = source("GC-001443"),
  emptyRival = item("discard rival", {
    kind: "move_hand",
    side: "opponent",
    destination: "discard",
    count: "all",
  });
const privacy = (seat: SeatId) =>
  check((s, g) => {
    for (const o of observers) {
      if (o.role === "player" && o.seat === seat) continue;
      const view = readMatch(s, o, g.scripts);
      expect(view).toMatchObject({ prompt: null, viewing: null });
      expect(JSON.stringify(view)).not.toContain("searchRef");
      if ("events" in view && o.role !== "player")
        expect(view.events.some((e) => e.type === "cardsInspected")).toBe(false);
    }
  });
test.each([clive, ortega, letter, xerosic])(
  "$name cannot act on an empty opposing hand",
  (card) => {
    testGame([dummy, card, emptyRival], [...opening, play(emptyRival), notPlayable(card)]);
  },
);
test.each([0, 2])("Clive privately inspects and draws twice %i, ignoring other Trainers", (n) => {
  const g = paired(
    (swap) => ({
      A: [dummy, G, L, clive],
      B: [dummy, ...secret(swap), letter, ...Array<CardDefinition>(n).fill(supporter)],
      steps: [
        ...opening,
        play(clive),
        privacy("A"),
        prompt((p, g) => {
          expect(p).toMatchObject({ targetSeat: "B", min: 0, max: 0 });
          expect(p.candidates?.map((c) => c.print)).toEqual(
            g.s.players.B.hand.map((id) => g.s.instances[id]!.printId),
          );
          return { kind: "select_cards", cards: [] };
        }),
      ],
    }),
    ["A", "B"],
  );
  expect(g.s.players.A.hand).toHaveLength(7 + 2 * n);
  expect(g.s.players.B.hand).toHaveLength(7);
});
test("Clive can still inspect when the draw pile is empty", () => {
  const empty = drain("self");
  const g = testGame([dummy, clive, empty], [...opening, play(empty), play(clive), pick(0)], {
    B: [dummy, supporter],
  });
  expect(g.s.players.A.deck).toEqual([]);
  expect(g.s.events.some((e) => e.type === "cardsInspected")).toBe(true);
});
test.each([0, 1])("Ortega must bottom one, only the opponent may draw, choice %i", (option) => {
  const g = paired(
    (swap) => ({
      A: [dummy, ortega, G, L],
      B: [dummy, ...secret(swap), supporter],
      steps: [
        ...opening,
        play(ortega),
        privacy("A"),
        prompt((p) => {
          expect(p).toMatchObject({ targetSeat: "B", min: 1, max: 1 });
          return { kind: "select_cards", cards: [String(p.options[1])] };
        }),
        privacy("B"),
        prompt((p) => {
          expect(p.options).toEqual([0, 1]);
          return { kind: "choose_option", option };
        }, "B"),
      ],
    }),
    ["A", "B"],
  );
  const { deck, hand } = g.s.players.B;
  expect(deck.at(-1)).toBe("B:2");
  expect(hand).toHaveLength(6 + option);
  expect(hand.some((id) => id === "B:14")).toBe(!!option);
});
test("Ortega's replacement draw stays hidden from the inspector", () => {
  const g = paired(
    (swap) => ({
      A: [dummy, ortega, G, L],
      B: [...pad([dummy, supporter], 14), ...secret(swap)],
      steps: [
        ...opening,
        play(ortega),
        pick(),
        { decide: ["B", { kind: "choose_option", option: 1 }] },
      ],
    }),
    ["B"],
  );
  expect(g.s.players.B.hand.at(-1)).toBe("B:14");
});
test("Xerosic asks the opponent to discard exactly the excess, keeping everything else hidden", () => {
  const g = paired(
    (swap) => ({
      A: [dummy, xerosic, G, L],
      B: [dummy, ...secret(swap), clive, supporter, letter, ortega],
      steps: [
        ...opening,
        play(xerosic),
        privacy("B"),
        prompt((p) => {
          expect(p).toMatchObject({ zone: "hand", min: 4, max: 4 });
          return { kind: "select_cards", cards: p.options.slice(2, 6).map(String) };
        }, "B"),
      ],
    }),
    ["B"],
  );
  expect(g.s.players.B.discard).toEqual(["B:3", "B:4", "B:5", "B:6"]);
  expect(g.s.players.B.hand).toEqual(["B:1", "B:2", "B:13"]);
});
test.each([3, 4, 5])("Xerosic with %i cards benched by B", (count) => {
  const bench = order(count).map((i) => i + 1);
  const g = testGame(
    [dummy, xerosic],
    [
      ...opening,
      ...(count === 3
        ? [
            play(xerosic),
            prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
          ]
        : [notPlayable(xerosic)]),
    ],
    { B: order(6).map((i) => basic("bench" + i)), bench: { B: bench } },
  );
  expect(g.s.players.B.hand).toHaveLength(Math.min(3, 7 - count));
});
test("Letter shuffles only the opponent's hand to the bottom and replaces its exact count", () => {
  const g = paired(
    (swap) => ({
      A: [dummy, letter, G, L],
      B: [dummy, ...secret(swap), supporter],
      steps: [play(letter)],
      tape: [order(6).reverse()],
    }),
    ["B"],
  );
  expect(g.s.players.B.hand).toEqual(order(6).map((i) => "B:" + (13 + i)));
  expect(g.s.players.B.deck.slice(-6)).toEqual(order(6).map((i) => "B:" + (6 - i)));
  expect(g.s.players.B.deck[0]).toBe("B:19");
  expect(g.s.players.A.hand).toHaveLength(6);
});
test("Letter can redraw the shuffled hand when the opposing deck was empty", () => {
  const empty = drain("opponent");
  const g = testGame([dummy, letter, empty], [play(empty), play(letter)], {
    tape: [order(53).reverse()],
  });
  expect(g.s.players.B.hand).toHaveLength(53);
  expect(g.s.players.B.hand[0]).toBe("B:59");
  expect(g.s.players.B.deck).toHaveLength(0);
});

test("Kofu places two private hand cards in chosen sequence before drawing", () => {
  const g = paired((swap) => ({
    A: [dummy, kofu, G, L, ...secret(swap)],
    steps: [
      ...opening,
      play(kofu),
      privacy("A"),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[3])] })),
      privacy("A"),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[2])] })),
    ],
  }));
  expect(g.s.players.A.deck.slice(-2)).toEqual(["A:5", "A:4"]);
  expect(g.s.players.A.hand.slice(-4)).toEqual(["A:15", "A:16", "A:17", "A:18"]);
});
test.each([4, 5, 6])("Kofu requires two other hand cards after paying %i", (n) => {
  const cost = pay(n);
  testGame(
    [dummy, kofu, cost],
    [
      ...opening,
      play(cost),
      pick(n),
      ...(n === 4 ? [play(kofu), pick(), pick()] : [notPlayable(kofu)]),
    ],
  );
});
test("Kofu may draw just the two returned cards", () => {
  const empty = drain("self");
  const g = testGame(
    [dummy, kofu, empty, G, L],
    [...opening, play(empty), play(kofu), pick(), pick()],
  );
  expect(g.s.players.A.hand.slice(-2)).toEqual(["A:3", "A:4"]);
  expect(g.s.players.A.deck).toEqual([]);
});

const weak = basic("火箭队的先锋", { hp: 10 });
const loss = [pass, hit("hit"), prize("B"), promote("A")];
test("Archer needs a Rocket KO on the last opponent's turn and redraws 5 versus 3", () => {
  const g = paired((swap) => ({
    A: [weak, dummy, archer, G, L, ...secret(swap)],
    B: [dummy, letter],
    bench: { A: [1] },
    steps: [...loss, play(archer)],
    tape: [order(51).reverse(), order(54)],
  }));
  expect(g.s.players.A.hand).toHaveLength(5);
  expect(g.s.players.B.hand).toHaveLength(3);
  expect(g.s.players.A.discard).toContain("A:2");
  expect(g.s.random.requests).toBe(5);
});
test("Archer leaves the opposing redraw private even after both hands shuffle", () => {
  paired(
    (swap) => ({
      A: [weak, dummy, archer, G, L],
      B: [dummy, ...secret(swap)],
      bench: { A: [1] },
      steps: [...loss, play(archer)],
      tape: [order(51), order(54).reverse()],
    }),
    ["B"],
  );
});
test("Archer rejects an unrelated or stale KO", () => {
  testGame([basic("other", { hp: 10 }), dummy, archer], [...loss, notPlayable(archer)], {
    bench: { A: [1] },
  });
  testGame([weak, dummy, archer], [...loss, ...opening, notPlayable(archer)], {
    bench: { A: [1] },
  });
});
test.each(["none", "own deck", "rival deck", "own hand", "rival hand"])(
  "Archer still needs a possible change after a Rocket KO, remaining cards in %s",
  (zone) => {
    const own = Number(zone.startsWith("own"));
    const rival = Number(zone.startsWith("rival"));
    const ko = item("bench KO", { kind: "allocate_damage_counters", total: 1, zone: "bench" });
    const clear = item(
      "clear both hands",
      { kind: "draw_cards", side: "opponent", count: 45 - own },
      { kind: "draw_cards", count: 46 - rival },
      { kind: "move_hand", side: "both", count: "all", destination: "discard" },
      ...(zone === "own hand"
        ? [{ kind: "draw_cards" as const, side: "opponent" as const, count: 1 }]
        : []),
      ...(zone === "rival hand" ? [{ kind: "draw_cards" as const, count: 1 }] : []),
    );
    const g = testGame(
      [...pad([dummy, weak], 59 - own), archer],
      [
        pass,
        play(ko),
        { decide: ["B", { kind: "allocate_counters", allocations: [1] }] },
        prize("B"),
        play(clear),
        pass,
        check((s) => {
          expect(s.previousTurn?.knockouts[0]?.victimSeat).toBe("A");
          expect(s.players.A.hand).toHaveLength(zone === "own hand" ? 2 : 1);
          expect(s.players.B.hand).toHaveLength(Number(zone === "rival hand"));
          expect(s.players.A.deck).toHaveLength(Number(zone === "own deck"));
          expect(s.players.B.deck).toHaveLength(Number(zone === "rival deck"));
        }),
        zone === "none" ? notPlayable(archer) : play(archer),
      ],
      { B: [dummy, ko, clear], bench: { A: [1] }, tape: [order(own), order(rival)] },
    );
    if (zone !== "none") {
      expect(g.s.players.A.hand).toHaveLength(own);
      expect(g.s.players.B.hand).toHaveLength(rival);
      expect(g.s.players.A.supporterUsed).toBe(true);
    }
  },
);
