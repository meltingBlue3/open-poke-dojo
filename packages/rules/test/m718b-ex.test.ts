import { expect, test } from "vitest";
import { Energy, queryEffectiveRetreat } from "@open-poke-dojo/engine";
import type { CardDefinition, EffectNode } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, order, slot } from "./duel.js";
import * as f from "./m71-fixture.js";
import { evolve, item, opening, pad, paired, prize, promote, secret } from "./m710-fixture.js";
const poke = (id: string) => {
  const c = f.source(id);
  if (c.category !== "pokemon") throw Error("expected Pokemon");
  return c;
};
const corner = poke("GC-001555"),
  pika = poke("GC-001398"),
  hooh = poke("GC-001658"),
  dog = poke("GC-001556"),
  gouge = poke("GC-001508"),
  wo = poke("GC-001429"),
  chi = poke("GC-001431"),
  shocks = poke("GC-001493"),
  roo = poke("GC-001370"),
  zap = poke("GC-001371"),
  monkey = poke("GC-001557"),
  frog = poke("GC-001407"),
  toad = poke("GC-001661"),
  milo = poke("GC-001552"),
  smith = poke("GC-001378"),
  metal = poke("GC-001434"),
  canine = poke("GC-001430");
const rainbow = Object.values(Energy);
const pack: CardDefinition = {
  ...identity("four units"),
  category: "energy",
  basic: false,
  energyProfile: { units: [rainbow, rainbow, rainbow, rainbow] },
};
const fire = f.source("GC-001785"),
  light = f.source("GC-001787"),
  dark = f.source("GC-001790");
const ab = (c: typeof corner, t = 0) =>
  ({ act: { kind: "ability", slot: c.abilities[0]!.id, target: t } }) as const;
const attack = (c: typeof corner, i = 0) =>
  ({ act: { kind: "attack", attack: c.attacks[i]!.id } }) as const;
const fired = (c: typeof corner, i = 0) => [f.attach(pack), attack(c, i)];
const badAbility = (c: typeof corner, t = 0) =>
  f.check((_, g) => expect(g.actions()).not.toContainEqual(ab(c, t).act));
const strong = basic("hard hit", {
  hp: 900,
  attacks: [{ id: "hit", name: "hit", damage: 300, cost: [] }],
});
const counters = (count: number) => ({ kind: "place_counter", count }) as const;
const aim = (zone: "bench" | "board") =>
  ({ kind: "select_target", side: "opponent", zone }) as const;
const eachBoard = (forEach: "opponent" | "self", n: number): EffectNode => ({
  kind: "sequence",
  forEach,
  nodes: [counters(n)],
});
const probe = (name: string, damage: number, a5Effect: EffectNode[], tera = false) =>
  basic(name, {
    ruleTags: tera ? ["tera"] : [],
    attacks: [{ id: "hit", name: "hit", damage, cost: [], a5Effect }],
  });
const hurt = item("seed bench", aim("bench"), counters(1)),
  seedActive = item("seed active", aim("board"), counters(1));
const noAttack = f.check((_, g) =>
  expect(g.actions().some((a) => a.kind === "attack")).toBe(false),
);
const retreatCost = (n: number) =>
  f.check((s, g) =>
    expect(queryEffectiveRetreat(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(n),
  );

const damage = (n: number) => f.check((s) => expect(s.players.B.active!.damageCounters).toBe(n));
const start2 = (middle: CardDefinition, last: CardDefinition) => [
  ...opening,
  evolve(middle),
  f.attach(pack),
  ...opening,
  evolve(last),
];

const prizes = (n: number) => f.check((_, g) => expect(g.prompt("A").max).toBe(n));
const stream = () => [ab(toad), f.host(), f.pick(1)];
const killCheck = f.check((s) => expect(s.events.some((e) => e.type === "knockout")).toBe(true));
test.each(["bare", "ability", "suppress-attacker", "suppress-defender"] as const)(
  "Cornerstone D6: %s",
  (mode) => {
    const seal = basic("seal", { abilities: [{ ...slot("test.seal") }] });
    const attacker = basic("attacker", { abilities: mode === "bare" ? [] : [slot("survive")] });
    const suppress = mode.startsWith("suppress");
    const g = f.testGame([attacker], [f.hit("hit")], {
      B: [corner, seal],
      bench: { B: suppress ? [1] : [] },
      scripts: [
        {
          id: "test.seal",
          benchSuppression: true,
          onQuerySuppression: ({ slot: a }) =>
            a.id === (mode === "suppress-attacker" ? "survive" : corner.abilities[0]!.id),
        },
      ],
    });
    expect(g.s.players.B.active!.damageCounters).toBe(mode === "ability" ? 0 : 1);
  },
);
test("Cornerstone ignores weakness, resistance and defender prevention", () => {
  const target = basic("walled", {
    hp: 600,
    weakness: { attribute: Energy.Fighting, factor: 2 },
    protections: { preventAttackDamage: true },
  });
  expect(
    f.testGame([corner, pack], [...fired(corner)], { B: [target] }).s.players.B.active!
      .damageCounters,
  ).toBe(14);
});
test("Pikachu survives a full lethal hit but not the following hit", () => {
  const g = f.testGame([strong], [f.hit("hit"), damage(19), f.pass, f.hit("hit"), killCheck], {
    B: [pika, f.dummy],
    bench: { B: [1] },
  });
  expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(1);
});
test("Pikachu atomically discards one four-unit card for three units", () => {
  const g = f.testGame(
    [pika, pack],
    [
      ...fired(pika),
      f.prompt((p) => {
        expect(p.requiredUnits).toBe(3);
        return { kind: "select_cards", cards: [String(p.options[0])] };
      }),
    ],
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.active!.damageCounters).toBe(30);
});
test("Ethan's hand energy only reaches one owned bench; quota and ordinary attachment stay independent", () => {
  const mate = basic("阿响的伙伴"),
    g = f.testGame(
      [hooh, mate, f.dummy, fire, fire, light],
      [
        ab(hooh),
        f.prompt((p) => {
          expect(p.options).toHaveLength(1);
          return { kind: "select_target", target: String(p.options[0]) };
        }),
        f.pick(2),
        badAbility(hooh),
        f.attach(light),
      ],
      { bench: { A: [1, 2] } },
    );
  expect(g.s.players.A.bench.map((h) => h.attachments.length)).toEqual([2, 0]);
});
test.each([0, 1])("Okidogi poisons itself only after an actual attachment, n=%i", (n) => {
  const g = f.testGame(
    [...pad([dog, pack]), dark],
    [...fired(dog), f.pick(n), f.pass, attack(dog, 1)],
    { tape: [order(46 - n)] },
  );
  expect(!!g.s.players.A.active!.conditions.poison).toBe(n > 0);
  expect(g.s.players.B.active!.damageCounters).toBe(n ? 26 : 13);
});
test("Gouging Fire cannot reuse only Blaze Blitz before switching", () => {
  const switcher = item("switch", { kind: "switch_active", side: "self", target: "active" });
  const g = f.testGame(
    [gouge, pack, f.dummy, switcher, switcher],
    [
      ...fired(gouge, 1),
      f.pass,
      f.check((_, g) => {
        expect(g.actions()).not.toContainEqual({ kind: "attack", attack: gouge.attacks[1]!.id });
        expect(g.actions()).toContainEqual({ kind: "attack", attack: gouge.attacks[0]!.id });
      }),
      f.play(switcher),
      f.host(),
      f.play(switcher),
      f.host(),
      attack(gouge, 1),
    ],
    { bench: { A: [2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(52);
});
test.each([false, true])("Wo-Chien uses opponent's actual prize, bench tera=%s", (tera) => {
  const victim = basic("one prize", { hp: 10 }),
    reserve = basic("bench", { hp: 200, ruleTags: tera ? ["tera"] : [] });
  const g = f.testGame(
    [victim, wo, pack],
    [f.attach(pack, 1), f.pass, f.hit("hit"), prize("B"), promote("A"), attack(wo), f.host()],
    { B: [f.dummy, reserve], bench: { A: [1], B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(tera ? 0 : 6);
});
test("Chi-Yu mills two from opponent", () => {
  const g = f.testGame([chi, pack], fired(chi));
  expect(g.s.players.B.discard).toHaveLength(2);
});
test("Chi-Yu chooses two reserves before looking at deck; no attachment to active or duplicate target", () => {
  const g = paired((swap) => ({
    A: [...pad([chi, pack, f.dummy, roo]), fire, fire, ...secret(swap)],
    steps: [...fired(chi, 1), f.opt(2), f.pick(2), f.pick(1), f.pick(1)],
    bench: { A: [2, 3] },
    tape: [order(44)],
  }));
  expect(g.s.players.A.bench.map((h) => h.attachments.length)).toEqual([1, 1]);
});
test("Sandy Shocks cannot activate before rival prizes drop to four; Earthspike locks all attacks next turn", () => {
  const g = f.testGame([shocks, pack], [badAbility(shocks), ...fired(shocks), f.pass, noAttack]);
  expect(g.s.players.B.active!.damageCounters).toBe(20);
});
test("Kangaskhan draws three and uses four adopted coin flips", () => {
  const g = f.testGame([roo, pack], [...fired(roo), f.pass, attack(roo, 1)], {
    tape: [true, false, true, false],
  });
  expect(g.s.players.B.active!.damageCounters).toBe(20);
  expect(g.s.players.A.hand.length).toBeGreaterThan(7);
});
test.each(["empty", "damaged", "tera"] as const)(
  "Zapdos active 120 even if no eligible bench; %s",
  (mode) => {
    const r = basic("reserve", { hp: 200, ruleTags: mode === "tera" ? ["tera"] : [] });
    const g = f.testGame(
      [zap, pack, hurt],
      [
        ...(mode === "empty" ? [] : [f.play(hurt), f.host()]),
        retreatCost(2),
        f.attach(pack),
        retreatCost(0),
        attack(zap),
        ...(mode === "empty" ? [] : [f.host()]),
      ],
      { B: [f.dummy, r], bench: { B: [1] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(12);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(
      mode === "damaged" ? 10 : mode === "tera" ? 1 : 0,
    );
  },
);
test.each([false, true])(
  "Munkidori prize reduction from real opponent attack damage; ally=%s",
  (ally) => {
    const b = [monkey, ally ? poke("GC-001559") : f.dummy];
    f.testGame([strong], [f.hit("hit"), killCheck, prizes(ally ? 1 : 2)], {
      B: b,
      bench: { B: [1] },
    });
  },
);
test("Iono evolves from the named Tadbulb and attaches twice without spending normal attachment", () => {
  const base = f.source("GC-001660"),
    g = f.testGame(
      [base, toad, light, light, pack, f.dummy],
      [...opening, evolve(toad), ...stream(), ...stream(), ...fired(toad), f.pass, noAttack],
      { bench: { A: [5] } },
    );
  expect(g.s.players.A.active!.attachments).toHaveLength(3);
});
test.each([false, true])(
  "Milotic stops damage and attack effects only from a Tera attacker: %s",
  (tera) => {
    const hitSleep = probe(
      "attacker",
      60,
      [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
      tera,
    );
    const g = f.testGame(
      [f.source("GC-000749"), milo],
      [...opening, evolve(milo), f.pass, f.hit("hit")],
      {
        B: [hitSleep],
      },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(tera ? 0 : 7);
    expect(!!g.s.players.A.active!.conditions.poison).toBe(!tera);
  },
);
test("Greninja's actual two-step evolution, bench hit and conditional active bonus", () => {
  const g = f.testGame(
    [f.source("GC-001093"), f.source("GC-001097"), frog, pack, seedActive],
    [
      ...start2(f.source("GC-001097"), frog),
      attack(frog),
      f.host(1),
      f.pass,
      f.play(seedActive),
      f.host(),
      attack(frog, 1),
    ],
    { B: [f.dummy, f.dummy], bench: { B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(4);
  expect(g.s.players.B.active!.damageCounters).toBe(25);
});
test("Tinkaton counts current hand and pierces defender effects", () => {
  const target = basic("wall", { hp: 900, protections: { preventAttackDamage: true } });
  const g = f.testGame(
    [f.source("GC-000351"), f.source("GC-000356"), smith, pack],
    [...start2(f.source("GC-000356"), smith), attack(smith), f.pass, attack(smith, 1)],
    { B: [target] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(14);
});
test("Melmetal counts valid Metal units and can fail its optional deck search", () => {
  const g = f.testGame(
    [f.source("GC-001240"), metal, pack],
    [...opening, evolve(metal), ...fired(metal), f.pick(0), f.pass, attack(metal, 1)],
    { tape: [order(45)] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(21);
});
test("Arcanine spends an entire multi-Fire-unit card once", () => {
  const g = f.testGame(
    [f.source("GC-000132"), canine, pack],
    [...opening, evolve(canine), ...fired(canine, 1), f.pick(1)],
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.active!.damageCounters).toBe(25);
});
test.each(["suppressed", "counters"] as const)(
  "Pikachu's full-HP survival is not universal: %s",
  (mode) => {
    const counter = probe("counters", 0, [eachBoard("opponent", 20)]);
    const attacker =
      mode === "suppressed" ? { ...strong, abilities: [slot("suppress_box")] } : counter;
    const g = f.testGame([attacker], [f.hit("hit"), killCheck], {
      B: [pika, f.dummy],
      bench: { B: [1] },
    });
    expect(g.s.events.some((e) => e.type === "survival")).toBe(false);
  },
);
test("Magnetic Absorption accepts exactly four remaining prizes and attaches to its own bench host", () => {
  const sacrifice = basic("two prizes", { hp: 10, prizes: 2 }),
    discard = item("pay basic fighting", { kind: "pay_discard_cost", count: 1, filter: "energy" });
  const g = f.testGame(
    [sacrifice, f.dummy, shocks, f.source("GC-001789"), discard],
    [
      f.play(discard),
      f.pick(1),
      badAbility(shocks, 2),
      f.pass,
      f.hit("hit"),
      { decide: ["B", { kind: "prize", slots: [0, 1] }] },
      promote("A"),
      ab(shocks, 1),
      f.pick(1),
      badAbility(shocks, 1),
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
});
test("KOs by counters do not reduce the prize with Pecharunt in play", () => {
  const rival = poke("GC-001559"),
    counter = probe("counter KO", 0, [aim("board"), counters(21)]);
  f.testGame([counter], [f.hit("hit"), f.host(), prizes(2)], {
    B: [monkey, rival],
    bench: { B: [1] },
  });
});
test("Munkidori's Headbutt blocks its own attack the next turn, not permanently", () => {
  const g = f.testGame(
    [monkey, pack],
    [...fired(monkey), f.pass, noAttack, ...opening, attack(monkey)],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(38);
});
test("Ho-Oh heals all allies including the bench, not the opposing side", () => {
  const wound = item("own counters", eachBoard("self", 7));
  const g = f.testGame([hooh, f.dummy, pack, wound], [f.play(wound), ...fired(hooh)], {
    bench: { A: [1] },
  });
  expect([g.s.players.A.active!, ...g.s.players.A.bench].map((h) => h.damageCounters)).toEqual([
    2, 2,
  ]);
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});
test("Tinkaton's hammer reads the hand at declaration, not an earlier cached value", () => {
  const g = f.testGame(
    [f.source("GC-000351"), f.source("GC-000356"), smith, pack],
    [
      ...start2(f.source("GC-000356"), smith),
      f.check((s) => expect(s.players.A.hand).toHaveLength(6)),
      attack(smith),
    ],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});
test("Arcanine adds damage per own counter", () => {
  const g = f.testGame(
    [f.source("GC-000132"), canine, pack],
    [f.pass, f.hit("hit"), evolve(canine), ...fired(canine)],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(4);
});
