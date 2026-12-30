import { Energy, type CardDefinition } from "@open-poke-dojo/engine";
import { expect, it } from "vitest";
import { basic, identity, order } from "./duel.js";
import * as f from "./m71-fixture.js";
import * as turns from "./m710-fixture.js";
import { battery, bench } from "./m714-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const { evolve, opening, field, noUse, use, equip, item, paired, pad, secret } = turns;
function mon(id: string) {
  const d = f.source(id);
  if (d.category !== "pokemon") throw Error(id);
  return d;
}
const power: CardDefinition = {
  ...identity("four units"),
  category: "energy",
  basic: false,
  energyProfile: { units: Array(4).fill(Object.values(Energy)) },
};
const ability = (slot: string, target = 0): ScenarioStep => ({
  act: { kind: "ability", target, slot },
});
const unavailable = (slot: string) =>
  f.check((_, g) =>
    expect(g.actions().some((a) => a.kind === "ability" && a.slot === slot)).toBe(false),
  );
const evolveTo = (d: CardDefinition) => [...opening, evolve(d)];
const frog = [mon("GC-001093"), mon("GC-001098")];
const flame = mon("GC-001647"),
  eevee = mon("GC-000523"),
  base = mon("GC-000291");
const factory = f.source("GC-001705");
const attack = (id: string) => [f.attach(power), f.hit(id)];

it.each([true, false])("Mimic Gem checks the opposing active only, Tera=%s", (tera) => {
  const foe = (tag: boolean) =>
    basic(tag ? "crystal" : "ordinary", { ruleTags: tag ? ["ex", "tera"] : [] });
  const g = f.testGame(
    [mon("GC-000161"), power],
    [
      f.attach(power),
      ...(tera
        ? [f.hit("E0534"), { decide: ["A", { kind: "resolve", index: 0 }] } as ScenarioStep]
        : [{ rejected: [{ kind: "attack", attack: "E0534" }, "rejected"] } as ScenarioStep]),
    ],
    { B: [foe(tera), foe(!tera)], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(tera ? 1 : 0);
});
it.each([true, false])(
  "Factory remembers a Supporter played before placement, Rocket=%s",
  (rocket) => {
    const supporter = rocket
      ? f.source("GC-001694")
      : ({
          ...item("visitor", { kind: "draw_cards", count: 1 }),
          subtype: "supporter" as const,
        } as CardDefinition);
    let n = 0;
    const g = f.testGame(
      [mon("GC-000036"), supporter, factory],
      [
        ...opening,
        f.play(supporter),
        field(factory),
        f.check((s) => {
          n = s.players.A.hand.length;
        }),
        ...(rocket ? [use] : []),
        noUse,
        f.pass,
        noUse,
        f.pass,
        noUse,
      ],
    );
    expect(g.s.players.A.hand.length).toBe(n + (rocket ? 3 : 1));
  },
);
it.each([true, false])("Gutsy Swing waives only its own cost with poison=%s", (poison) => {
  const middle = mon("GC-000114"),
    last = mon("GC-000115");
  const dust = item("dust", { kind: "condition", spec: { kind: "poison" }, side: "self" });
  const g = f.testGame(
    [mon("GC-000111"), middle, last, dust],
    [
      ...evolveTo(middle),
      ...evolveTo(last),
      ...(poison ? [f.play(dust)] : []),
      f.check((_, g) =>
        expect(g.actions().filter((a) => a.kind === "attack")).toEqual(
          poison ? [{ kind: "attack", attack: "E1769" }] : [],
        ),
      ),
      ...(poison ? [f.hit("E1769")] : []),
    ],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(poison ? 25 : 0);
});
it.each([true, false])("Toxic Powder requires the attached Booster, equipped=%s", (equipped) => {
  const tool = f.source("GC-001497");
  const g = f.testGame(
    [mon("GC-000421"), tool],
    [
      unavailable("F0106"),
      ...(equipped ? [equip(tool), ability("F0106"), unavailable("F0106")] : []),
    ],
  );
  expect(!!g.s.players.A.active!.conditions.poison).toBe(false);
  expect(!!g.s.players.B.active!.conditions.poison).toBe(equipped);
});
it.each([true, false])("Fire Off moves a whole card supplying Fire, eligible=%s", (yes) => {
  const knight = mon("GC-000292"),
    energy = yes ? battery : f.G;
  const g = f.testGame(
    [base, knight, energy, f.dummy],
    [
      f.attach(energy, 1),
      ...evolveTo(knight),
      ...(yes ? [ability("F0065"), f.pick()] : []),
      unavailable("F0065"),
    ],
    { bench: { A: [3] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(Number(yes));
});
it("Clairvoyant Sense keeps the hand private until attachment and draws twice", () => {
  const bird = mon("GC-000567"),
    psychic = f.source("GC-001788");
  const g = paired((swap) => ({
    A: [mon("GC-000566"), bird, psychic, f.dummy, f.G, f.L, ...secret(swap)],
    bench: { A: [3] },
    steps: [...evolveTo(bird), ability("F0019"), f.pick(), f.host(), unavailable("F0019")],
  }));
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(g.s.players.A.hand).toHaveLength(7);
});
it("Quilava reveals the named card once, Typhlosion counts it in discard with Victini", () => {
  const q = mon("GC-000039"),
    t = mon("GC-000040"),
    adventure = f.source("GC-001693"),
    cost = item("cost", {
      kind: "pay_discard_cost",
      count: 1,
      predicate: { kind: "name", value: adventure.name },
    });
  const g = f.testGame(
    [...pad([mon("GC-000038"), q, t, mon("GC-000873"), cost, power]), adventure],
    [
      ...evolveTo(q),
      ability("F0186"),
      f.pick(),
      unavailable("F0186"),
      f.play(cost),
      f.pick(),
      ...evolveTo(t),
      ...attack("E0051"),
    ],
    { bench: { A: [3] }, tape: [order(44)] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(11);
});
it("Spidops charges itself from discard and counts only Rocket forms", () => {
  const spider = mon("GC-001656"),
    cost = f.pay(1);
  const g = f.testGame(
    [mon("GC-001655"), spider, cost, f.G, mon("GC-000036"), f.dummy, power],
    [
      ...evolveTo(spider),
      unavailable("F0020"),
      f.play(cost),
      f.pick(),
      ability("F0020"),
      f.pick(),
      unavailable("F0020"),
      ...attack("E0054"),
    ],
    { bench: { A: [4, 5] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.B.active!.damageCounters).toBe(6);
});
it.each([0, 1])("Durant may decline its entry mill (%i)", (choice) => {
  const ant = mon("GC-001597");
  const g = f.testGame([f.dummy, ant], [bench(ant), f.opt(choice)]);
  expect(g.s.players.B.discard).toHaveLength(choice);
});
it.each([true, false])("Crustle blocks ex damage only, ex=%s", (ex) => {
  const crab = mon("GC-000948");
  const g = f.testGame([mon("GC-000946"), crab], [...evolveTo(crab), f.pass, f.hit("hit")], {
    B: [basic("foe", { ruleTags: ex ? ["ex"] : ["V"] })],
  });
  expect(g.s.players.A.active!.damageCounters).toBe(ex ? 0 : 1);
});
it.each([true, false])("Rabsca shield covers only the Bench, live=%s", (live) => {
  const beetle = mon("GC-000340");
  const foe = basic("spread", {
    attacks: [
      {
        id: "spread",
        name: "spread",
        damage: 10,
        cost: [],
        targets: { benchDamage: 20, all: true },
      },
    ],
  });
  const g = f.testGame(
    [mon("GC-000338"), beetle, f.dummy],
    [...opening, ...(live ? [evolve(beetle)] : []), f.pass, f.hit("spread")],
    { B: [foe], bench: { A: [2] } },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(1);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(live ? 0 : 2);
});
it.each([true, false])("Rocket Veil protects only basic Rocket Pokemon (%s)", (rocket) => {
  const foe = basic("burner", {
    attacks: [
      {
        id: "burn",
        name: "burn",
        damage: 10,
        cost: [],
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "burn" } }],
      },
    ],
  });
  const g = f.testGame(
    [rocket ? mon("GC-001655") : f.dummy, mon("GC-000036")],
    [f.pass, f.hit("burn")],
    {
      B: [foe],
      bench: { A: [1] },
      tape: [false],
    },
  );
  expect(!!g.s.players.A.active!.conditions.burn).toBe(!rocket);
});

it.each([true, false])("Regigigas checks Tera, not just ex (%s)", (tera) => {
  const g = f.testGame([mon("GC-000866"), power], attack("E1201"), {
    B: [basic("foe", { hp: 600, ruleTags: tera ? ["ex", "tera"] : ["ex"] })],
  });
  expect(g.s.players.B.active!.damageCounters).toBe(tera ? 33 : 10);
});
it.each([true, false])("Enamorus also considers matching Benched types (%s)", (match) => {
  const g = f.testGame([mon("GC-001335"), power], attack("E0133"), {
    B: [basic("grass", { hp: 600, attribute: Energy.Grass }), f.dummy],
    bench: { B: match ? [1] : [] },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(match ? 20 : 8);
});
it.each([true, false])("Chi-Yu checks and removes an opposing Stadium (%s)", (present) => {
  const g = f.testGame(
    [mon("GC-000448"), power],
    [f.pass, ...(present ? [field(factory)] : []), f.pass, ...attack("E1804")],
    { B: [f.dummy, factory] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(present ? 12 : 6);
  expect(g.s.players.B.discard).toHaveLength(Number(present));
  expect(g.s.stadium).toBeNull();
});
it("Roaring Moon counts Ancient Trainers of both subtypes and ignores the cost item", () => {
  const cost = item("seed", { kind: "pay_discard_cost", count: 2 });
  const g = f.testGame(
    [mon("GC-000449"), cost, f.source("GC-001497"), f.source("GC-001533"), power],
    [f.play(cost), f.pick(2), ...attack("E0446")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(9);
});
it("Ceruledge counts discarded cards, not units, then removes all Energy", () => {
  const knight = mon("GC-001601"),
    cost = f.pay(2);
  const g = f.testGame(
    [base, knight, cost, battery, f.G, power],
    [...evolveTo(knight), f.play(cost), f.pick(2), ...attack("E3842"), f.pass, f.hit("E4132")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(35);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
});
it("Darmanitan counts rival basic Energy only and hits a Benched target", () => {
  const ape = mon("GC-000120"),
    cost = f.pay(2);
  const g = f.testGame(
    [mon("GC-000119"), ape, power],
    [
      f.pass,
      f.play(cost),
      f.prompt((p) => ({ kind: "select_cards", cards: p.options.slice(0, 2).map(String) }), "B"),
      f.pass,
      evolve(ape),
      ...attack("E1791"),
      f.pass,
      f.hit("E2384"),
      f.host(),
    ],
    { B: [f.dummy, cost, battery, f.G, f.dummy], bench: { B: [4] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(9);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
});
it("Flareon attaches two to one Bench host and locks next turn", () => {
  const g = f.testGame(
    [...pad([eevee, flame, power, f.dummy]), f.G, f.L],
    [
      ...evolveTo(flame),
      ...attack("E2391"),
      f.pick(2),
      f.host(1),
      f.pass,
      f.hit("E2613"),
      f.pass,
      f.check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(false)),
    ],
    { bench: { A: [3] }, tape: [order(43)] },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(2);
});
it("Leafeon counts all rival units and heals up to 100 on each Bench host only", () => {
  const leaf = mon("GC-001646");
  const foe = basic("spread damage", {
    hp: 600,
    attacks: [
      {
        id: "spread",
        name: "spread",
        cost: [],
        damage: 20,
        targets: { benchDamage: 120, all: true },
      },
    ],
  });
  const g = f.testGame(
    [eevee, leaf, power, f.dummy, f.dummy],
    [
      f.pass,
      f.attach(battery, 1),
      f.hit("spread"),
      evolve(leaf),
      ...attack("E4160"),
      f.pass,
      f.hit("E4224"),
    ],
    { B: [foe, battery, f.dummy], bench: { A: [3, 4], B: [2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(41);
  expect(g.s.players.A.active!.damageCounters).toBe(2);
  expect(g.s.players.A.bench.map((h) => h.damageCounters)).toEqual([2, 2]);
});
it("Eevee caps its search by distinct available types", () => {
  const g = f.testGame(
    [...pad([eevee, power], 14), f.dummy, f.dummy, base],
    [
      ...attack("E1793"),
      f.prompt((p) => {
        expect(p.max).toBe(2);
        return { kind: "select_cards", cards: [String(p.options[0]), String(p.options[2])] };
      }),
    ],
    { tape: [order(44)] },
  );
  expect(g.s.players.A.hand).toHaveLength(8);
});
it.each([true, false])("Greninja forms have distinct target and discard rules, Tera=%s", (tera) => {
  const ninja = mon(tera ? "GC-001408" : "GC-001409");
  const g = f.testGame(
    [...frog, ninja, power],
    [
      ...evolveTo(frog[1]!),
      ...evolveTo(ninja),
      ...attack(tera ? "E1017" : "D1988"),
      ...(tera ? [f.opt(0)] : []),
      f.pass,
      f.hit(tera ? "E0883" : "E2923"),
      f.host(),
      ...(tera ? [f.host(), f.pick()] : []),
    ],
    { B: [basic("high HP", { hp: 700 }), f.dummy], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(tera ? 29 : 64);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(tera ? 12 : 0);
  expect(g.s.players.A.active!.attachments).toHaveLength(tera ? 0 : 1);
});
it.each([true, false])("Quilava checks only deck size, empty=%s", (empty) => {
  const q = mon("GC-000039"),
    drain = f.drain("self");
  const g = f.testGame(
    [mon("GC-000038"), q, drain],
    [
      ...evolveTo(q),
      ...(empty ? [f.play(drain)] : [ability("F0186"), f.pick(0)]),
      unavailable("F0186"),
    ],
    { tape: empty ? [] : [order(45)] },
  );
  expect(g.s.players.A.deck.length).toBe(empty ? 0 : 45);
});
