import { expect, test } from "vitest";
import {
  fitsCardSelection,
  readMatch,
  restoreMatch,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, order, slot } from "./duel.js";
import {
  G,
  L,
  cardIndex,
  check,
  drain,
  dummy,
  host,
  notPlayable,
  pass,
  pay,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { field, opening, pad, paired, secret } from "./m710-fixture.js";
import type { ScenarioGame } from "./table-scenarios.js";

const ethan = source("GC-001693"),
  clavell = source("GC-001419"),
  receiver = source("GC-001685"),
  ball = source("GC-001683"),
  bell = source("GC-001611"),
  larry = source("GC-001652"),
  cass = source("GC-001583"),
  drone = source("GC-001459"),
  salvatore = source("GC-001532");
const fire = source("GC-001785"),
  base = basic("火箭队的甲"),
  evolution = basic("火箭队的乙", {
    basic: false,
    stage: "stage1",
    evolvesFrom: base.name,
  });
const noLeak = check((s, g) => {
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
function reveals(g: ScenarioGame) {
  return g.s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []));
}
function find(
  card: CardDefinition,
  pool: CardDefinition[],
  allowed: number[],
  count: number,
  coin?: boolean,
) {
  const g = paired((swap) => ({
    A: [...pad([dummy, card, G, L]), ...pool, ...secret(swap)],
    tape: [...(coin === undefined ? [] : [coin]), order(45 - count)],
    steps: [
      ...opening,
      play(card),
      noLeak,
      prompt((p) => {
        expect(p.min).toBe(0);
        expect(p.candidates).toHaveLength(45);
        expect(p.options).toEqual(allowed.map((i) => p.candidates![i]!.searchRef));
        return { kind: "select_cards", cards: p.options.slice(0, count).map(String) };
      }),
    ],
  }));
  const expected = allowed.slice(0, count).map((i) => "A:" + (15 + i));
  if (count) expect(g.s.players.A.hand.slice(-count)).toEqual(expected);
  expect(reveals(g)).toEqual(expected);
  expect(g.s.players.A.deck).toHaveLength(45 - count);
}
test("Ethan mixes Basic Fire with named Pokémon, including evolutions, up to three total", () => {
  const named = basic("阿响的同伴"),
    evo = basic("阿响的进化", { basic: false, stage: "stage1", evolvesFrom: named.name });
  find(ethan, [fire, named, ethan, evo, special, fire, base], [0, 1, 3, 5], 3);
});
test("Clavell uses printed HP <=120 on Basics, never the 120 HP evolution", () => {
  const small = basic("small", { hp: 120 }),
    big = basic("big", { hp: 130 });
  find(clavell, [small, big, evolution, base, small, base], [0, 3, 4, 5], 3);
});
test("Transceiver requires a Supporter and matches the name fragment anywhere", () => {
  const supporter: CardDefinition = {
    ...identity("来自火箭队的指令"),
    category: "trainer",
    subtype: "supporter",
    requires: "none",
    effect: [],
  };
  find(receiver, [base, ball, supporter, ethan, source("GC-001696")], [2, 4], 1);
});
test.each([true, false])("Great Ball searches exactly one Rocket stage, heads=%s", (heads) => {
  find(ball, [dummy, base, evolution, source("GC-001329"), receiver], [heads ? 2 : 1], 1, heads);
});
test.each([ball, ethan, clavell, receiver])(
  "$name can fail a filtered search and still shuffles",
  (card) => {
    const g = testGame([dummy, card], [...opening, play(card), pick(0)], {
      tape: [...(card === ball ? [true] : []), order(45)],
    });
    expect(g.s.players.A.deck).toHaveLength(45);
    expect(reveals(g)).toEqual([]);
    expect(g.s.random.requests).toBe(card === ball ? 5 : 4);
  },
);
test("Call Bell is legal on the second player's first turn only and searches Supporters", () => {
  const g = paired(
    (swap) => ({
      A: [dummy, bell, G, L],
      B: [...pad([dummy, bell, bell], 14), receiver, ethan, ...secret(swap)],
      tape: [order(45)],
      steps: [
        notPlayable(bell),
        pass,
        play(bell),
        prompt((p) => {
          expect(p.options).toEqual([p.candidates![1]!.searchRef]);
          return { kind: "select_cards", cards: p.options.map(String) };
        }, "B"),
        pass,
        notPlayable(bell),
        pass,
        notPlayable(bell),
      ],
    }),
    ["B"],
  );
  expect(reveals(g)).toEqual(["B:15"]);
});
test.each([
  ethan,
  clavell,
  receiver,
  ball,
  drone,
  salvatore,
  source("GC-001613"),
  source("GC-001534"),
])("$name cannot search an empty deck", (card) => {
  const empty = drain("self");
  testGame([dummy, card, empty], [...opening, play(empty), notPlayable(card)]);
});
test("Bell still requires a deck in the opening window", () => {
  const empty = drain("self");
  testGame([dummy], [pass, play(empty), notPlayable(bell)], { B: [dummy, bell, empty] });
});

test.each([1, 2])("Cassiopeia needs the last card and privately takes %i", (n) => {
  const cost = pay(6);
  const g = paired((swap) => ({
    A: [...pad([dummy, cass, cost, G, L]), ...secret(swap)],
    tape: [order(45 - n)],
    steps: [
      ...opening,
      notPlayable(cass),
      play(cost),
      pick(6),
      play(cass),
      noLeak,
      prompt((p) => {
        expect(p).toMatchObject({ min: 1, max: 2 });
        expect(fitsCardSelection(p, [])).toBe(false);
        return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
      }),
    ],
  }));
  expect(g.s.players.A.hand).toHaveLength(n);
  expect(reveals(g)).toEqual([]);
});

test("Larry discards the entire hand before privately selecting one card per allowed group", () => {
  const g = paired((swap) => ({
    A: [
      ...pad([dummy, larry, G, L]),
      evolution,
      base,
      clavell,
      fire,
      special,
      receiver,
      ...secret(swap),
    ],
    tape: [order(42)],
    steps: [
      ...opening,
      play(larry),
      noLeak,
      prompt((p, game) => {
        expect(game.s.players.A.hand).toHaveLength(0);
        expect(p).toMatchObject({ min: 0, max: 3 });
        const refs = p.candidates!.map((c) => c.searchRef);
        expect(fitsCardSelection(p, refs.slice(0, 2))).toBe(false);
        expect(p.options).not.toContain(refs[4]);
        expect(p.options).not.toContain(refs[5]);
        return { kind: "select_cards", cards: [refs[0]!, refs[2]!, refs[3]!] };
      }),
    ],
  }));
  expect(g.s.players.A.hand).toEqual(["A:15", "A:17", "A:18"]);
  expect(g.s.players.A.discard).toHaveLength(8);
  expect(reveals(g)).toEqual(g.s.players.A.hand);
});
test("Larry can search with no other hand cards, or discard without a deck", () => {
  const cost = pay(6),
    empty = drain("self");
  const g = testGame(
    [dummy, larry, cost],
    [...opening, play(cost), pick(6), play(larry), pick(0)],
    { tape: [order(45)] },
  );
  expect(g.s.players.A.hand).toEqual([]);
  const d = testGame([dummy, larry, empty], [...opening, play(empty), play(larry)]);
  expect(d.s.players.A.hand).toEqual([]);
  expect(d.s.players.A.deck).toEqual([]);
});
test.each([true, false])(
  "Drone takes exactly one private card on two heads, granular=%s",
  (granular) => {
    const g = paired((swap) => ({
      A: [...pad([dummy, drone, G, L], 14), ...secret(swap)],
      tape: [true, true, order(45)],
      granular,
      steps: [
        play(drone),
        noLeak,
        prompt((p) => {
          expect(p).toMatchObject({ min: 1, max: 1 });
          return { kind: "select_cards", cards: [String(p.options[0])] };
        }),
      ],
    }));
    expect(g.s.players.A.hand.at(-1)).toBe("A:14");
    expect(reveals(g)).toEqual([]);
  },
);
test.each([
  [false, true],
  [true, false],
  [false, false],
])("Drone always flips twice %s %s", (a, b) => {
  const g = testGame([dummy, drone], [play(drone)], { tape: [a!, b!] });
  expect(g.s.random.requests).toBe(5);
  expect(g.s.players.A.deck).toHaveLength(46);
  expect(g.s.players.A.hand).toHaveLength(6);
});
test.each([false, true])("Drone uses both adopted flips when raw heads=%s", (raw) => {
  const reverse = "test.reverse-drone-coin";
  const g = testGame(
    [basic("flipper", { abilities: [slot(reverse)] }), drone],
    [play(drone), ...(raw ? [] : [pick()])],
    {
      scripts: [{ id: reverse, wouldFlipCoin: ({ value }) => !value }],
      tape: [raw, raw, ...(raw ? [] : [order(45)])],
    },
  );
  const flips = g.s.progress.coins.at(-1)!.rounds.at(-1)!.flips;
  expect(flips.map(({ raw, adopted }) => [raw, adopted])).toEqual([
    [raw, !raw],
    [raw, !raw],
  ]);
  expect(g.s.players.A.deck).toHaveLength(raw ? 46 : 45);
});

const hostWithAbility = basic("seed", { abilities: [slot("std.cover-protection")] });
const plain = basic("plain", { basic: false, stage: "stage1", evolvesFrom: "seed" });
const printed = basic("printed", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "seed",
  abilities: [slot("std.cover-protection")],
});
const invalidPlan = check((s, g) => {
  const save = structuredClone(s),
    plan = save.stack.at(-1)!.stepState;
  if (plan?.kind !== "behavior") throw Error("expected pending deck evolution");
  plan.data.card = "A:15";
  expect(restoreMatch(save, g.config, g.scripts).status).not.toBe("restored");
});
test("Salvatore evolves a just-benched host with an Ability and excludes printed Abilities", () => {
  const watch = source("GC-001704");
  const g = paired((swap) => ({
    A: [
      ...pad([dummy, salvatore, hostWithAbility, watch, G, L]),
      printed,
      plain,
      evolution,
      ...secret(swap),
    ],
    tape: [order(44)],
    steps: [
      notPlayable(salvatore),
      ...opening,
      field(watch),
      { handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, hostWithAbility)) }) },
      play(salvatore),
      noLeak,
      prompt((p) => {
        expect(p.options).toEqual([p.candidates![1]!.searchRef]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      invalidPlan,
      host(),
    ],
  }));
  const layers = g.s.players.A.bench[0]!.layers;
  expect(layers.map((x) => x.cards[0])).toEqual(["A:2", "A:16"]);
  expect(g.s.players.A.deck).toHaveLength(44);
});
test("Salvatore works on the second player's opening turn or can fail to find a match", () => {
  const g = testGame(
    [dummy],
    [
      pass,
      play(salvatore),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
    ],
    { B: [...pad([hostWithAbility, salvatore], 14), plain], tape: [order(45)] },
  );
  expect(g.s.players.B.active!.layers).toHaveLength(2);
  const d = testGame([dummy, salvatore], [...opening, play(salvatore), pick(0)], {
    tape: [order(45)],
  });
  expect(d.s.players.A.active!.layers).toHaveLength(1);
});
