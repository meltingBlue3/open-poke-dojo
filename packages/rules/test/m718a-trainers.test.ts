import { expect, test } from "vitest";
import {
  Energy,
  queryEffectiveRetreat,
  queryEffectiveWeakness,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, order } from "./duel.js";
import {
  G,
  L,
  attach,
  check,
  drain,
  dummy,
  hit,
  host,
  notPlayable,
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
import {
  draw,
  equip,
  evolve,
  field,
  noUse,
  opening,
  pad,
  paired,
  secret,
  use,
  prize,
  promote,
} from "./m710-fixture.js";

const ball = source("GC-001567"),
  cipher = source("GC-001530"),
  gear = source("GC-001736"),
  flute = source("GC-001565"),
  box = source("GC-001515");
const dragon = basic("dragon", { attribute: Energy.Dragon, hp: 300 });
const wave = basic("wave", {
  attacks: [
    { id: "wave", name: "wave", damage: 80, cost: [], targets: { benchDamage: 40, all: true } },
  ],
});
test("bottom seven shows exactly those faces and hides a declined choice from all other observers", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, ball, G, L], 57), dummy, ...secret(swap)],
    steps: [
      play(ball),
      prompt((p, g) => {
        expect(p.candidates?.map((c) => c.print)).toEqual(
          g.s.players.A.deck.slice(-7).map((id) => g.s.instances[id]!.printId),
        );
        return { kind: "select_cards", cards: [] };
      }),
      pick(0),
    ],
    tape: [order(46).reverse()],
  }));
  expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(false);
});
test("bottom ball never selects a Pokemon outside the seven; only the taken one is revealed", () => {
  const g = testGame(
    [...pad([dummy, ball], 14), dummy, ...Array<CardDefinition>(44).fill(G), dragon],
    [
      play(ball),
      pick(0),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
    { tape: [order(45)] },
  );
  expect(g.s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []))).toEqual(["A:59"]);
});
test("cipher keeps both ordered choices private at each prompt and can resolve with only one card", () => {
  const thin = draw(44);
  const g = paired((swap) => ({
    A: [...pad([dummy, cipher, G, L], 15), ...secret(swap)],
    steps: [...opening, play(cipher), pick(1), pick(1)],
    tape: [order(43)],
  }));
  expect(g.s.players.A.deck.slice(0, 2)).toEqual(["A:15", "A:16"]);
  testGame([dummy, cipher, thin], [...opening, play(thin), play(cipher), pick(1)], {
    tape: [order(0)],
  });
});
test("the reused Pokegear lets a player decline a matching Supporter and shuffles", () => {
  const g = testGame([...pad([dummy, gear], 14), cipher], [play(gear), pick(0)], {
    tape: [order(46)],
  });
  expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(false);
});
test.each([0, 1])(
  "flute publicly reveals five only, then benches %i opposing basics from deck",
  (n) => {
    const g = testGame([dummy, flute], [play(flute), opt(n)], {
      B: [...pad([dummy], 13), dragon, G, L, G, L],
      tape: [order(47 - n)],
    });
    expect(g.s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []))).toEqual(
      order(5).map((i) => "B:" + (13 + i)),
    );
    expect(g.s.players.B.bench).toHaveLength(n);
    expect(g.s.events.some((e) => e.type === "handCardsBenched")).toBe(false);
  },
);
test("a public full bench prevents flute use before the deck is seen", () => {
  testGame([dummy, flute], [notPlayable(flute)], {
    B: [dummy, dragon, dummy, dragon, dummy, dragon],
    bench: { B: [1, 2, 3, 4, 5] },
  });
});
test.each([true, false])(
  "surprise bomb places effect counters on the appropriate side, heads=%s",
  (heads) => {
    const bomb = source("GC-001684");
    const g = testGame([dummy, bomb], [play(bomb), ...(heads ? [host(1)] : [])], {
      B: [dummy, dummy],
      bench: { B: [1] },
      tape: [heads],
    });
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(heads ? 2 : 0);
    expect(g.s.players.A.active!.damageCounters).toBe(heads ? 0 : 2);
  },
);
test("order box ends through checkup even if the private item search declines", () => {
  const g = testGame([dummy, box], [play(box), pick(0)], { tape: [order(46)] });
  expect(g.s.current).toBe("B");
  expect(g.s.events.some((e) => e.type === "checkup")).toBe(true);
});
test.each(["GC-001544", "GC-001522"])(
  "conditional deck search can decline without leaking candidates: %s",
  (gid) => {
    const c = source(gid);
    const g = testGame([dummy, c], [play(c), pick(0)], { tape: [order(46)] });
    expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(false);
  },
);
test("trimmer counts the paid Item outside the hand and the rival chooses first", () => {
  const c = source("GC-001519");
  const g = testGame(
    [dummy, c],
    [
      ...opening,
      play(c),
      prompt((p) => ({ kind: "select_cards", cards: p.options.slice(0, p.min).map(String) }), "B"),
      prompt((p) => ({ kind: "select_cards", cards: p.options.slice(0, p.min).map(String) })),
    ],
  );
  expect([g.s.players.A.hand.length, g.s.players.B.hand.length]).toEqual([5, 5]);
});
test.each([
  ["GC-001623", 2],
  ["GC-001847", 1],
  ["GC-001718", 4],
] as const)("healing %s has a damage gate and precise scope", (gid, remaining) => {
  const c = source(gid);
  const g = testGame([dragon, dummy, c], [notPlayable(c), pass, hit("wave"), play(c)], {
    B: [wave],
    bench: { A: [1] },
  });
  expect(g.s.players.A.active!.damageCounters).toBe(remaining);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(gid === "GC-001718" ? 0 : 4);
});
test("Dragon Elixir cannot heal a wounded non-Dragon", () => {
  const c = source("GC-001623");
  testGame([dummy, c], [pass, hit("wave"), notPlayable(c)], { B: [wave] });
});
test.each([true, false])(
  "comedian returns both hands before its single owner flip (%s)",
  (heads) => {
    const c = source("GC-001722");
    const g = testGame([dummy, c], [...opening, play(c)], { tape: [order(52), order(53), heads] });
    expect([g.s.players.A.hand.length, g.s.players.B.hand.length]).toEqual(heads ? [5, 3] : [3, 5]);
  },
);
test("strip equipment targets one opponent; discard one Tool and one whole special Energy", () => {
  const c = source("GC-001691"),
    goggles = source("GC-001437");
  const g = testGame(
    [dummy, c],
    [pass, equip(goggles), attach(special), pass, play(c), host(), pick(1), pick(1)],
    { B: [dummy, goggles, special] },
  );
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.discard).toHaveLength(2);
});
test("fan responds to positive opposing attack damage, never splits multi-unit Energy", () => {
  const c = source("GC-001580");
  const g = testGame([dummy, c], [equip(c), pass, attach(special), hit("hit"), pick(1), host()], {
    B: [dummy, dummy, special],
    bench: { B: [1] },
  });
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.bench[0]!.attachments[0]?.role).toBe("special_energy");
});
test("goggles and balloon query the current stage under tool suppression", () => {
  const goggles = source("GC-001437"),
    balloon = source("GC-001438"),
    tower = source("GC-001592");
  const first = basic("first", { weakness: { attribute: Energy.Water, factor: 2 } });
  const one = basic("one", {
    basic: false,
    stage: "stage1",
    evolvesFrom: first.name,
    weakness: { attribute: Energy.Fire, factor: 2 },
  });
  const two = basic("two", { basic: false, stage: "stage2", evolvesFrom: one.name, retreat: 3 });
  const weakness = (factor: number | null) =>
    check((s, g) =>
      expect(
        queryEffectiveWeakness(rulesPosition(s, g.scripts), s.players.A.active!)?.factor ?? null,
      ).toBe(factor),
    );
  const retreat = (n: number) =>
    check((s, g) =>
      expect(queryEffectiveRetreat(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(n),
    );
  testGame(
    [first, goggles, one],
    [equip(goggles), weakness(null), ...opening, evolve(one), weakness(2)],
  );
  testGame(
    [first, balloon, one, two, tower],
    [
      equip(balloon),
      retreat(1),
      ...opening,
      evolve(one),
      ...opening,
      evolve(two),
      retreat(0),
      field(tower),
      retreat(3),
    ],
  );
});
test("wilds applies to both sides except Fighting; replacing it removes the extra retreat cost", () => {
  const wilds = source("GC-001447"),
    tower = source("GC-001592"),
    fighting = basic("fighter", { attribute: Energy.Fighting });
  const costs = (a: number, b: number) =>
    check((s, g) => {
      const p = rulesPosition(s, g.scripts);
      expect([
        queryEffectiveRetreat(p, s.players.A.active!),
        queryEffectiveRetreat(p, s.players.B.active!),
      ]).toEqual([a, b]);
    });
  testGame([dummy, wilds], [field(wilds), costs(2, 1), pass, field(tower), costs(1, 1)], {
    B: [fighting, tower],
  });
});
test("practice room applies only to opponent Active damage of Stage 1 attackers", () => {
  const room = source("GC-001470"),
    one = basic("stage one", { ...wave, basic: false, stage: "stage1", evolvesFrom: dummy.name });
  const g = testGame([dummy, one, room], [field(room), ...opening, evolve(one), hit("wave")], {
    B: [dummy, dummy],
    bench: { B: [1] },
  });
  expect([g.s.players.B.active!.damageCounters, g.s.players.B.bench[0]!.damageCounters]).toEqual([
    9, 4,
  ]);
});
test("vest applies only while behind on prizes", () => {
  const weak = basic("weak", { hp: 10 }),
    vest = source("GC-001461");
  const g = testGame(
    [weak, dummy, vest],
    [equip(vest, 1), pass, hit("wave"), prize("B"), promote("A"), pass, hit("wave")],
    { B: [wave], bench: { A: [1] } },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(8);
});
test("Levincia requires public basic Lightning and enforces 1..2; Cycling Road needs a nonempty deck", () => {
  const city = source("GC-001702"),
    cycling = source("GC-001504"),
    discard = pay(2),
    empty = drain("self");
  testGame(
    [dummy, city, L, L, discard],
    [
      field(city),
      noUse,
      play(discard),
      pick(2),
      use,
      prompt((p) => {
        expect([p.min, p.max]).toEqual([1, 2]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      noUse,
    ],
  );
  testGame([dummy, cycling, G, empty], [field(cycling), use, pick(1), noUse]);
  testGame([dummy, cycling, G, empty], [field(cycling), play(empty), noUse]);
});

test("machine includes a name substring only on a Tool; Buddy matches the current opposing name", () => {
  const machine = source("GC-001544"),
    buddy = source("GC-001522"),
    tm = source("GC-001459");
  const fixtureTool = {
    ...source("GC-001437"),
    name: "复刻 招式学习器 试验",
    gameplayId: "fixture-tool" as CardDefinition["gameplayId"],
    definitionId: "fixture-tool.r1" as CardDefinition["definitionId"],
  };
  const fake = basic("招式学习器 宝可梦");
  const g = testGame(
    [...pad([dummy, machine], 14), fixtureTool, fake, tm],
    [
      play(machine),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
    { tape: [order(45)] },
  );
  expect(g.s.players.A.hand.at(-1)).toBe("A:14");
  const h = testGame([...pad([dummy, buddy], 14), dragon, fake], [play(buddy), pick(1)], {
    B: [dragon],
    tape: [order(45)],
  });
  expect(h.s.players.A.hand.at(-1)).toBe("A:14");
});
