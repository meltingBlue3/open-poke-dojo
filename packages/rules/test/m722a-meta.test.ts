import { rulesPosition } from "../src/index.js";
import { Energy, queryEffectiveMaxHP, pokemon } from "@open-poke-dojo/engine";
import { expect, it } from "vitest";
import { basic, order } from "./duel.js";
import * as f from "./m71-fixture.js";
import { item, opening, field, evolve, pad, paired, draw, prize, promote } from "./m710-fixture.js";
import { bench } from "./m714-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

import * as fixture from "./m722a-fixture.js";
const { source, testGame, attach, play, pick, host, pass, hit, dummy, G, L, F } = f;
const { check, notPlayable, pay, opt, prompt } = f;
const { power, rival, pair, ability, strike, noAttack, olive, middle, seed, grow, extras } =
  fixture;
it.each([0, 2, 6])(
  "six picks, one hit per recipient, ignoring weakness and resistance (%i active)",
  (n) => {
    const target = basic("target", {
      hp: 400,
      weakness: n === 2 ? { attribute: Energy.Grass, factor: 2 } : null,
      resistance: n === 6 ? { attribute: Energy.Grass, amount: 30 } : null,
    });
    const g = testGame(
      [seed, middle, olive, power],
      [...grow, hit("E3811"), ...Array.from({ length: 6 }, (_, i) => host(i < n ? 0 : 1))],
      { ...pair, B: [target, rival], granular: true },
    );
    expect(g.s.events.filter((e) => e.type === "damage")).toHaveLength(n === 2 ? 2 : 1);
    expect(g.s.players.B.active!.damageCounters).toBe(n * 2);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe((6 - n) * 2);
  },
);
it("aromatic shot clears poison before checkup", () => {
  const poison = item("poison", { kind: "condition", side: "self", spec: { kind: "poison" } });
  const g = testGame([seed, middle, olive, power, poison], [...grow, play(poison), hit("E4220")]);
  expect(g.s.players.A.active!.conditions.poison).toBeFalsy();
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});
it.each([0, 1])("optional recoil %i", (choice) => {
  const c = source("P0533.17488");
  const g = testGame(
    [basic("搬运小匠"), c, power],
    [...opening, evolve(c), attach(power), hit("E2719"), opt(choice)],
  );
  expect(g.s.players.A.active!.damageCounters).toBe(choice * 3);
  expect(g.s.players.B.active!.damageCounters).toBe(5 + choice * 3);
});
it.each([true, false])("stadium splash %s", (yes) => {
  const stadium = source("Y1545");
  const g = testGame(
    [source("P1003.16299"), F, stadium],
    [attach(F), ...(yes ? [field(stadium)] : []), hit("E1810")],
    pair,
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(yes ? 3 : 0);
  expect(g.s.stadium).toBeFalsy();
});
it.each([true, false])("darkness increases both HP and damage %s", (yes) => {
  const energy = yes ? power : F;
  const g = testGame(
    [source("P1014.17497"), energy, F],
    [attach(energy), ...opening, attach(F), hit("D1776")],
  );
  expect(queryEffectiveMaxHP(rulesPosition(g.s, g.scripts), g.s.players.A.active!)).toBe(
    yes ? 230 : 130,
  );
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 17 : 7);
});
const boss = source("Y1212");
it("returning darkness causes a checkpoint knockout", () => {
  const g = testGame(
    [source("P1014.17497"), power, rival],
    [
      attach(power),
      pass,
      hit("strike"),
      pass,
      play(boss),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
    ],
    { B: [strike(130), boss, ...extras], bench: { A: [2] } },
  );
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(true);
});
it.each([
  [true, false],
  [false, true],
  [true, true],
  [false, false],
])("energy return %s and attachment %s", (theirs, own) => {
  const g = testGame(
    [dummy, boss, ...(own ? [G] : []), ...extras],
    [
      pass,
      ...(theirs ? [attach(L)] : []),
      pass,
      ...(theirs || own
        ? [play(boss), ...(theirs ? [pick()] : []), ...(own ? [pick()] : [])]
        : [notPlayable(boss)]),
    ],
    { B: [rival, L] },
  );
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.active!.attachments).toHaveLength(Number(own));
  expect(g.s.players.B.discard).toHaveLength(0);
});
it.each([true, false])("dynamo requires a benched recipient %s", (yes) => {
  const eel = source("P603.22489"),
    cost = pay(1);
  const g = testGame(
    [basic("麻麻小鱼"), eel, L, cost, rival],
    [
      play(cost),
      pick(),
      ...opening,
      evolve(eel),
      ...(yes ? [ability("F0296"), pick(), host()] : []),
      check((_, game) => expect(game.actions().some((a) => a.kind === "ability")).toBe(false)),
    ],
    { bench: { A: yes ? [4] : [] } },
  );
  expect(g.s.players.A.discard).toHaveLength(yes ? 1 : 2);
  if (yes) expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
});
const rotom = source("P479.18632");
it("only players learn the inspected hand, all items and tools are discarded", () => {
  const tool = source("Y1211"),
    ball = item("ball", { kind: "draw_cards", count: 1 });
  const g = paired(
    (swap) => ({
      A: [rotom, L, G, F],
      B: [dummy, ball, tool, boss, ...(swap ? [F, G] : [G, F])],
      steps: [attach(L), hit("E2584"), pick(0)],
    }),
    ["A", "B"],
  );
  expect(g.s.players.B.discard).toHaveLength(2);
});
it.each([true, false])("short circuit counts opposing units %s", (yes) => {
  const g = testGame(
    [rotom, L],
    [attach(L), pass, ...(yes ? [attach(power)] : []), pass, hit("E2671")],
    { B: [dummy, power] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 10 : 0);
});
const frog = source("P656.21290");
it.each([0, 1, 2])("private flock search %i", (n) => {
  const g = paired((swap) => ({
    A: [...pad([source("P656.16230"), power], 14), frog, frog, ...(swap ? [G, L] : [L, G])],
    steps: [attach(power), hit("E1279"), pick(n)],
    tape: [order(46 - n)],
  }));
  expect(g.s.players.A.bench).toHaveLength(n);
});
it.each([0, 3])("private drill search %i", (n) => {
  const mole = source("P529.16285");
  const g = paired((swap) => ({
    A: [...pad([dummy, mole], 14), F, F, F, ...(swap ? [L, G] : [G, L])],
    steps: [bench(mole), opt(1), pick(n)],
    tape: [order(46 - n)],
  }));
  expect(g.s.players.A.discard).toHaveLength(n);
});
it.each([true, false])("refill pays one energy, coin %s", (heads) => {
  const engine = source("P0966.13917"),
    cost = pay(2);
  const g = testGame(
    [basic("噗隆隆"), engine, power, cost, G, G, L],
    [
      attach(power),
      play(cost),
      pick(2),
      ...opening,
      evolve(engine),
      ability("F0822"),
      pick(),
      check((s) => expect(s.players.A.hand).toHaveLength(6)),
      hit("E0232"),
    ],
    { tape: [heads] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(heads ? 18 : 9);
});
it.each([1, 2, 3])("anti-plasma selects exactly available targets %i", (n) => {
  const colress = item("阿克罗玛的实验", { kind: "draw_cards", count: 1 });
  const g = testGame(
    [source("P646.18717"), G],
    [
      attach(G),
      noAttack("E0839"),
      pass,
      play(colress),
      pass,
      hit("E0839"),
      ...Array.from({ length: n }, () => host()),
    ],
    {
      B: [dummy, colress, rival, basic("third", { hp: 300 })],
      bench: { B: [2, 3].slice(0, n - 1) },
    },
  );
  const { A, B } = g.s.players;
  expect(A.active!.attachments).toHaveLength(0);
  expect([B.active!, ...B.bench].map((h) => h.damageCounters)).toEqual(Array(n).fill(11));
});
it.each([true, false])("blazing kicks discard two units with or without a bench %s", (yes) => {
  const chicken = source("P257.19989"),
    mid = source("P256.19988"),
    fire = source("Y458");
  const g = testGame(
    [source("P255.19987"), mid, chicken, fire, fire, G],
    [
      attach(fire),
      ...opening,
      evolve(mid),
      attach(fire),
      ...opening,
      evolve(chicken),
      attach(G),
      hit("E0031"),
      ...(yes ? [host()] : []),
      pick(2),
    ],
    yes ? pair : {},
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  if (yes) expect(g.s.players.B.bench[0]!.damageCounters).toBe(12);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});
const giraffe = source("P203.17455"),
  armor = source("Y1397");
it.each([true, false])("own bench hit and basic ex shield %s", (ex) => {
  const attacker = basic("attacker", { ...strike(40), ruleTags: ex ? ["ex"] : [] });
  const g = testGame(
    [giraffe, armor, power, rival],
    [attach(power), hit("E1634"), host(), pass, evolve(armor), hit("E3529"), host(), hit("strike")],
    { B: [attacker, dummy], bench: { A: [3], B: [1] } },
  );
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(1);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(3);
  expect(g.s.players.A.active!.damageCounters).toBe(ex ? 0 : 4);
});
it("lucky attachment and next-turn attack lock", () => {
  const g = testGame(
    [source("P113.17541"), power, L, rival],
    [
      attach(power),
      hit("E0075"),
      pick(),
      host(1),
      pass,
      hit("E0082"),
      pass,
      noAttack("E0075"),
      noAttack("E0082"),
    ],
    { bench: { A: [3] } },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
});
it.each([true, false])("Zoroark I counts bench and copies a move %s", (yes) => {
  const fox = source("P571.22848");
  const g = testGame(
    [basic("索罗亚"), fox, power],
    [
      ...opening,
      evolve(fox),
      attach(power),
      hit("E1035"),
      pass,
      hit("E1239"),
      { decide: ["A", { kind: "resolve", index: 0 }] },
    ],
    yes ? pair : {},
  );
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 4 : 1);
});
it.each([true, false])("Zoroark H counts ex and V once each %s", (yes) => {
  const fox = source("P571.18686");
  const g = testGame(
    [basic("索罗亚"), fox, power],
    [...opening, evolve(fox), attach(power), hit("E0285")],
    yes
      ? {
          B: [basic("ex", { hp: 300, ruleTags: ["ex"] }), basic("v", { ruleTags: ["V"] })],
          bench: { B: [1] },
        }
      : pair,
  );
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 12 : 0);
});
it.each([true, false])("axe knockout only applies to basics %s", (yes) => {
  const axe = source("P612.22527"),
    mid = source("P611.22526"),
    evo = basic("evolved", { basic: false, evolvesFrom: dummy.name, hp: 300, stage: "stage1" });
  const g = testGame(
    [source("P610.22525"), mid, axe, power],
    [
      attach(power),
      ...opening,
      evolve(mid),
      pass,
      ...(yes ? [] : [evolve(evo)]),
      pass,
      evolve(axe),
      hit("E1062"),
      check((s) => expect(s.players.B.active!.damageCounters).toBe(yes ? 8 : 16)),
      pass,
      hit("E0983"),
    ],
    { B: [dummy, evo] },
  );
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(yes);
});
it.each([3, 4])("low deck boundary at %i", (n) => {
  const mill = draw(46 - n);
  const g = testGame(
    [source("P1001.18588"), power, mill],
    [attach(power), play(mill), hit("E2747"), ...(n === 3 ? [pick()] : []), pass, hit("E2412")],
    pair,
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(n === 3 ? 12 : 0);
  expect(g.s.players.A.deck).toHaveLength(0);
});
it.each([true, false])("laser flame lightning %s", (yes) => {
  const fire = source("Y458"),
    third = yes ? L : G;
  const g = testGame(
    [source("P643.21639"), fire, G, third],
    [attach(fire), ...opening, attach(G), ...opening, attach(third), hit("E5305")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 16 : 8);
});
it.each([true, false])("zero-cost draw and Ethan revenge %s", (yes) => {
  const opener = yes ? source("P0172.20020") : basic("other", { hp: 30 });
  const g = testGame(
    [opener, source("P0127.19952"), power],
    [
      attach(power, 1),
      ...(yes ? [hit("E0819"), check((s) => expect(s.players.A.deck).toHaveLength(45))] : [pass]),
      hit("strike"),
      prize("B"),
      promote("A"),
      hit("E0561"),
    ],
    { B: [strike(40)], bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 20 : 7);
});
it.each([50, 60])("gust and moon extra prize %i", (hp) => {
  const clef = source("P036.11399");
  const g = testGame(
    [basic("皮皮"), clef, power],
    [
      ...opening,
      evolve(clef),
      attach(power),
      hit("E0086"),
      host(),
      pass,
      hit("E0089"),
      ...(hp === 50 ? [{ decide: ["A", { kind: "prize", slots: [0, 1] }] } as ScenarioStep] : []),
    ],
    { B: [dummy, basic("victim", { hp })], bench: { B: [1] } },
  );
  expect(g.s.players.A.prizes.filter((p) => !p.card)).toHaveLength(hp === 50 ? 2 : 0);
});
it("J Froakie has a distinct attack and requires two units", () => {
  const g = testGame(
    [frog, G, G],
    [attach(G), noAttack("D0122"), ...opening, attach(G), hit("D0122")],
  );
  expect(pokemon(g.s, g.s.players.A.active!).hp).toBe(70);
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
it("promo beam pays Psychic and two colorless", () => {
  const psychic = source("Y461"),
    turn = [attach(G), ...opening];
  const g = testGame(
    [giraffe, armor, psychic, G, G],
    [...turn, evolve(armor), ...turn, attach(psychic), hit("E3529")],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});
