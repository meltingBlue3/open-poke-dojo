import { expect, test } from "vitest";
import { copyableAttacks } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, slot } from "./duel.js";
import {
  attach,
  check,
  dummy,
  hit,
  host,
  pass,
  pick,
  play,
  opt,
  source,
  testGame,
} from "./m71-fixture.js";
import { equip, evolve, item, pad, promote } from "./m710-fixture.js";
import { battery, bench } from "./m714-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const last = source("GC-001488"),
  ambush = source("GC-001463"),
  crown = source("GC-001511"),
  turtle = source("GC-001609"),
  mew = source("GC-001664");
const gas = slot("gas");
test("Ambush filters undamaged targets and the tool expires", () => {
  const hurt = item(
    "seed bench",
    { kind: "select_target", side: "opponent", zone: "bench" },
    { kind: "place_counter", count: 1 },
  );
  const g = testGame(
    [dummy, ambush, battery, hurt],
    [
      play(hurt),
      host(),
      attach(battery),
      equip(ambush),
      hit("Y1321.attack"),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(1)),
      host(),
    ],
    { B: [dummy, dummy], bench: { B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(11);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});
const copy = basic("copy", {
  hp: 600,
  attacks: [{ id: "copy", name: "copy", damage: 0, cost: [], copy: { from: "opponent" } }],
});
test.each([false, true])("last prize gate on granted and copied attack (copy=%s)", (borrow) => {
  const two = basic("two", { hp: 10, prizes: 2 }),
    one = basic("one", { hp: 10 });
  const rival = basic("rival", { hp: 600, attacks: last.grantedAttacks! });
  const take = (start: number): ScenarioStep[] => [
    pass,
    hit("hit"),
    { decide: ["B", { kind: "prize", slots: [start, start + 1] }] },
    promote("A"),
  ];
  const attack = borrow ? "copy" : "Y1359.attack";
  const user = borrow ? copy : dummy;
  const g = testGame(
    [...pad([two, two, one, user, last, last, battery], 13), battery],
    [
      attach(battery, 2),
      ...take(0),
      ...take(2),
      check((s, g) =>
        expect(
          copyableAttacks(rulesPosition(s, g.scripts), copy.attacks[0]!).map((x) => x.body.id),
        ).toEqual(["hit"]),
      ),
      attach(battery, 1),
      equip(last),
      { rejected: [{ kind: "attack", attack: "Y1359.attack" }, "rejected"] },
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slot: 4 }] },
      promote("A"),
      equip(last),
      hit(attack),
      ...(borrow ? [{ decide: ["A", { kind: "resolve", index: 1 }] } as ScenarioStep] : []),
    ],
    {
      B: [basic("opponent", { hp: 600, attacks: [...basic("hit").attacks, ...rival.attacks] })],
      bench: { A: [1, 2, 3] },
    },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(28);
});
test.each([false, true])("Walking Wake pierces only with a live ability (%s)", (muted) => {
  const wall = basic("wall", {
    hp: 500,
    protections: { preventAttackDamage: true },
    abilities: muted ? [gas] : [],
  });
  const poison = item("poison", { kind: "condition", side: "opponent", spec: { kind: "poison" } });
  const g = testGame(
    [source("GC-001509"), battery, poison],
    [play(poison), attach(battery), hit("E0283")],
    { B: [wall] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(muted ? 1 : 25);
});
test.each([0, 1])(
  "Twin Blades pierces active and bench shields, ignoring other Crowns (%i)",
  (target) => {
    const wall = basic("wall", { protections: { preventAttackDamage: true } });
    const g = testGame(
      [crown, crown, battery],
      [attach(battery), hit("E0405"), host(), host(target)],
      { B: [wall, turtle, source("GC-000869")], bench: { A: [1], B: [1, 2] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(5);
    expect(g.s.players.B.bench[target]!.damageCounters).toBe(5);
  },
);
test("two Cobalt Commands stack on a different Future attacker and Laser Blade locks the next turn", () => {
  const g = testGame(
    [source("GC-001492"), crown, crown, battery],
    [
      attach(battery),
      hit("E0370"),
      pass,
      { rejected: [{ kind: "attack", attack: "E0370" }, "rejected"] },
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(24);
});
test("Union Beat blocks the second player's opening, including a copied slot", () => {
  const g = testGame(
    [dummy],
    [
      pass,
      attach(battery),
      { rejected: [{ kind: "attack", attack: "E0275" }, "rejected"] },
      pass,
      pass,
      hit("E0275"),
    ],
    { B: [turtle, battery, dummy], bench: { B: [2] } },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(3);
  if (turtle.category !== "pokemon") throw Error();
  testGame(
    [basic("copyable union", { attacks: [turtle.attacks[0]!] })],
    [pass, { rejected: [{ kind: "attack", attack: "copy" }, "rejected"] }],
    { B: [copy] },
  );
});
test.each(["basic", "colorless", "evolved"])(
  "Crown Opal evaluates the actual attacker %s",
  (mode) => {
    const base = basic("base", { hp: 500, attribute: mode === "colorless" ? 11 : 5 }),
      stage = basic("evolution", {
        basic: false,
        stage: "stage1",
        evolvesFrom: base.name,
        hp: 500,
      });
    const g = testGame(
      [turtle, battery],
      [
        attach(battery),
        pass,
        pass,
        hit("E0347"),
        ...(mode === "evolved" ? [evolve(stage)] : []),
        hit("hit"),
      ],
      { B: [base, stage] },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(mode === "basic" ? 0 : 1);
  },
);
test("three Rockets block declaration, four allow it and double Rocket Energy counts as one card", () => {
  const rocket = source("GC-000006"),
    energy = source("GC-001707");
  const g = testGame(
    [mew, rocket, rocket, rocket, battery, energy],
    [
      attach(energy, 1),
      pass,
      pass,
      attach(battery),
      { rejected: [{ kind: "attack", attack: "E0301" }, "rejected"] },
      bench(rocket),
      hit("E0301"),
      opt(1),
      pick(),
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(22);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(0);
});
test("Gas disables Power Saver", () => {
  const g = testGame([mew, battery], [attach(battery), hit("E0301")], {
    B: [basic("gas", { hp: 500, abilities: [gas] })],
  });
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});
