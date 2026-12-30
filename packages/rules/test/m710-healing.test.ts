import { expect, test } from "vitest";
import { Energy, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, order, slot } from "./duel.js";
import {
  G,
  L,
  attach,
  cardIndex,
  check,
  drain,
  dummy,
  hit,
  host,
  notPlayable,
  pass,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import {
  equip,
  field,
  noUse,
  opening,
  pad,
  paired,
  prize,
  promote,
  secret,
  use,
} from "./m710-fixture.js";

const milk = source("GC-001476"),
  potion = source("GC-001677"),
  clemont = source("GC-001631"),
  hall = source("GC-001591"),
  town = source("GC-001396"),
  band = source("GC-001805");
const drawTwo = source("GC-001500"),
  lightning = basic("Lightning", { attribute: Energy.Lightning });
const wave = basic("splash", {
  hp: 500,
  attacks: [
    {
      id: "splash",
      name: "splash",
      cost: [],
      damage: 80,
      targets: { benchDamage: 40, all: true },
    },
  ],
});
const counts = (...counters: number[]) =>
  check((s) => {
    const { active, bench } = s.players.A;
    expect([active!, ...bench].map((h) => h.damageCounters)).toEqual(counters);
  });
const afterWave = [pass, hit("splash")];

test("Clemont heals only damaged Lightning Pokémon across one's own board", () => {
  testGame(
    [lightning, dummy, lightning, clemont],
    [...afterWave, counts(8, 4, 4), play(clemont), counts(2, 4, 0)],
    { B: [wave], bench: { A: [1, 2] } },
  );
  testGame([lightning, clemont], [...opening, notPlayable(clemont)]);
  testGame([dummy, clemont], [...afterWave, notPlayable(clemont)], { B: [wave] });
});
test("Potion heals without Energy, never targets the undamaged, and caps the heal", () => {
  testGame(
    [dummy, potion, potion, dummy],
    [
      notPlayable(potion),
      pass,
      hit("hit"),
      play(potion),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_target", target: String(p.options[0]) };
      }),
      counts(0, 0),
      notPlayable(potion),
    ],
    { bench: { A: [3] } },
  );
});
test("Potion discards exactly one Energy card from the healed host even for a partial heal", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, dummy, potion, special, G, L, band], 13), ...secret(swap)],
    bench: { A: [1] },
    B: [wave],
    steps: [
      attach(special, 1),
      equip(band, 1),
      ...afterWave,
      attach(G),
      play(potion),
      host(1),
      counts(8, 0),
      prompt((p) => {
        expect(p).toMatchObject({ zone: "attachment", min: 1, max: 1 });
        expect(p.options).toHaveLength(1);
        expect(p.candidates?.[0]?.host).toBe(1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  }));
  expect(g.s.players.A.bench[0]!.attachments.map((a) => a.card)).toEqual(["A:6"]);
  expect(g.s.players.A.active!.attachments.map((a) => a.card)).toEqual(["A:4"]);
  expect(g.s.players.A.discard).toContain("A:3");
});
test("Potion offers both Energy cards and deducts six counters even when more remain", () => {
  const g = testGame(
    [dummy, G, L, potion],
    [
      attach(G),
      ...afterWave,
      attach(L),
      play(potion),
      host(),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_cards", cards: [String(p.options[1])] };
      }),
      counts(2),
    ],
    { B: [wave] },
  );
  expect(g.s.players.A.active!.attachments.map((a) => a.card)).toEqual(["A:1"]);
});
test("Milk requires both damage and more prizes remaining, granting up to 60 HP", () => {
  const weak = basic("weak", { hp: 10 });
  testGame([dummy, milk], [...afterWave, notPlayable(milk)], { B: [wave] });
  testGame([weak, dummy, milk], [pass, hit("hit"), prize("B"), promote("A"), notPlayable(milk)], {
    bench: { A: [1] },
  });
  testGame(
    [weak, dummy, milk],
    [
      ...afterWave,
      prize("B"),
      promote("A"),
      counts(4),
      ...afterWave,
      counts(12),
      play(milk),
      host(),
      counts(6),
    ],
    { B: [wave], bench: { A: [1] } },
  );
});

test("Community Center needs damage plus a supporter this turn, heals the whole board once", () => {
  testGame(
    [dummy, dummy, hall, drawTwo],
    [
      field(hall),
      noUse,
      ...afterWave,
      noUse,
      play(drawTwo),
      use,
      counts(7, 3),
      noUse,
      ...opening,
      noUse,
    ],
    { bench: { A: [1] }, B: [wave] },
  );
});
test("Community Center checks both players independently and can follow the supporter", () => {
  const g = testGame(
    [wave, hall, drawTwo],
    [
      hit("splash"),
      play(drawTwo),
      pass,
      play(drawTwo),
      field(hall),
      noUse,
      pass,
      noUse,
      play(drawTwo),
      use,
      noUse,
    ],
    { B: [dummy, drawTwo, drawTwo] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(7);
  expect(g.s.players.A.active!.damageCounters).toBe(0);
});
test("Mesagoza searches one Pokémon on heads, then allows the rival's own independent tails", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, town, G, L], 14), dummy, ...secret(swap)],
    steps: [
      field(town),
      use,
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        expect(p).toMatchObject({ min: 0, max: 1 });
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      noUse,
      pass,
      use,
      noUse,
    ],
    tape: [true, order(45), false],
  }));
  expect(g.s.players.A.hand).toContain("A:14");
  expect(g.s.players.B.deck).toHaveLength(46);
  expect(g.s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []))).toEqual(["A:14"]);
});
test("Mesagoza may fail a heads search and still shuffles, no use with an empty deck", () => {
  const empty = drain("self");
  const g = testGame([dummy, town], [field(town), use, pick(0), noUse], {
    tape: [true, order(46)],
  });
  expect(g.s.random.requests).toBe(5);
  testGame([dummy, town, empty], [field(town), play(empty), noUse]);
});

const locked = basic("locks", {
  attribute: Energy.Colorless,
  abilities: [slot("stadium_lock"), slot("block_items_and_tools")],
});
test.each([town, hall, source("GC-001539"), source("GC-001469")])(
  "Stadium lock blocks $name before placement",
  (stadium: CardDefinition) => {
    testGame(
      [dummy, stadium],
      [
        check((_, g) => {
          const a = { kind: "stadium", card: g.hand(cardIndex(g, stadium)) } as const;
          expect(g.actions()).not.toContainEqual(a);
          expect(g.rejected(a)).toBe("rejected");
        }),
      ],
      { B: [locked] },
    );
  },
);
test.each([
  source("GC-001680"),
  source("GC-001613"),
  source("GC-001459"),
  source("GC-001683"),
  source("GC-001685"),
  source("GC-001569"),
])("opposing item lock denies $name", (card: CardDefinition) => {
  testGame([dummy, card], [notPlayable(card)], { B: [locked] });
});
