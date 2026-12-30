import { expect, it } from "vitest";
import {
  lookup,
  queryEffectiveMaxHP,
  type AbilitySlotId,
  type MatchState,
  type ValueExpr,
} from "@open-poke-dojo/engine";
import { opening } from "../src/index.js";
import {
  active,
  attack,
  attach,
  cold,
  config,
  cycle,
  evolve,
  pass,
  stadium,
  tool,
  use,
  condition,
} from "./scenarios.js";

function trace(s: MatchState) {
  const event = cold(s).events.find((e) => e.type === "damage");
  if (event?.type !== "damage") throw Error("missing damage trace");
  return event.trace;
}
function setup(damageExpr: ValueExpr, suppress = false) {
  const c = config(
    ["cn:30006", "cn:30001", "cn:30002", "cn:209"],
    [suppress ? "cn:31034" : "cn:9100", "cn:30001", "cn:209"],
  );
  const user = lookup(c.content, "cn:30006"),
    source = lookup(c.content, "cn:209"),
    defender = lookup(c.content, c.decks.B[0]!);
  if (
    user.category !== "pokemon" ||
    defender.category !== "pokemon" ||
    source.category !== "pokemon"
  )
    throw Error("forms");
  user.attribute = 5;
  user.attacks = [{ id: "scale", name: "计量", damage: 20, cost: [11], damageExpr }];
  source.abilities = [
    {
      id: "field" as AbilitySlotId,
      name: "领域",
      staticModifiers: [
        {
          kind: "override_weakness",
          scope: "opponent_board",
          target: { kind: "attribute", value: 10 },
          attribute: 5,
          factor: 2,
          blockedByAbilityProtection: true,
        },
      ],
    },
  ];
  defender.hp = 300;
  defender.attribute = 10;
  defender.weakness = { attribute: 2, factor: 2 };
  defender.resistance = null;
  return pass(attach(pass(attach(opening(c, [3], [2]), "cn:30001")), "cn:30001"));
}

it("uses effective energy units, then applies only an unsuppressed opposing weakness override", () => {
  for (const suppressed of [false, true]) {
    const s = setup(
      {
        kind: "mul",
        factor: 20,
        expr: { kind: "attached_energy_units", scope: "opponent_active" },
      },
      suppressed,
    );
    expect(trace(attack(s, "scale"))).toMatchObject({
      D1: 60,
      D3: suppressed ? null : 120,
      D6: suppressed ? 60 : 120,
    });
  }
});

it("counts both benches and compares surplus against the required cost, not energy cards", () => {
  expect(
    trace(
      attack(
        setup({ kind: "mul", factor: 20, expr: { kind: "bench_count", scope: "both" } }),
        "scale",
      ),
    ).D1,
  ).toBe(60);
  const s = setup({
    kind: "if",
    cond: { kind: "gte", expr: { kind: "surplus_energy" }, min: 2 },
    then: { kind: "const", value: 80 },
  });
  expect(trace(attack(s, "scale")).D1).toBe(20);
  expect(trace(attack(attach(s, "cn:30002"), "scale")).D1).toBe(100);
});

it("clears all special conditions at A5 without healing counters or ending other attack effects", () => {
  const c = config(
    ["cn:30006", "cn:30016"],
    ["cn:9100"],
    [true],
    [condition("poison"), condition("burn"), condition("confusion")],
  );
  const user = lookup(c.content, "cn:30006");
  if (user.category !== "pokemon") throw Error("form");
  user.attacks = [
    {
      id: "clear",
      name: "恢复",
      damage: 10,
      cost: [],
      a5Effect: [
        {
          kind: "modifier",
          side: "self",
          modifier: {
            kind: "cannot_attack",
            scope: "entity",
            duration: "until_end_of_next_turn_of",
            nextTurnOf: "A",
            value: 1,
          },
        },
        { kind: "behavior", id: "cure.conditions" },
      ],
    },
  ];
  const foe = lookup(c.content, "cn:9100");
  if (foe.category !== "pokemon") throw Error("form");
  foe.attacks = [{ id: "hit", name: "撞击", damage: 20, cost: [] }];
  const s = use(attack(pass(opening(c)), "hit"));
  expect(active(s).conditions.exclusive?.kind).toBe("confusion");
  const healed = cold(attack(s, "clear"));
  expect(active(healed).conditions).toEqual(active(healed, "B").conditions);
  expect(active(healed).damageCounters).toBe(2);
  expect(healed.modifiers.some((m) => m.kind === "cannot_attack")).toBe(true);
});

it("a basic-only tool stays attached but stops modifying maximum HP when the host evolves", () => {
  const c = config(["cn:30006", "cn:30007", "cn:30021"]);
  lookup(c.content, "cn:30021").hpBonusBasicOnly = true;
  const before = tool(opening(c), "cn:30021");
  const after = cold(evolve(cycle(before), "cn:30007"));
  const base = lookup(c.content, "cn:30006"),
    evolved = lookup(c.content, "cn:30007");
  if (base.category !== "pokemon" || evolved.category !== "pokemon") throw Error("forms");
  expect(queryEffectiveMaxHP(before, active(before))).toBe(base.hp + 50);
  expect(queryEffectiveMaxHP(after, active(after))).toBe(evolved.hp);
  expect(active(after).attachments).toHaveLength(1);
});

it("counts matching effective units and checks ownership of a Stadium at D1", () => {
  const c = config(["cn:31030", "cn:30002", "cn:11005"], ["cn:9100", "cn:11005"]);
  const user = lookup(c.content, "cn:31030"),
    rival = lookup(c.content, "cn:9100");
  if (user.category !== "pokemon" || rival.category !== "pokemon") throw Error("forms");
  rival.hp = 300;
  rival.weakness = rival.resistance = null;
  lookup(c.content, "cn:30002").energyProfile = { units: [[3, 5], [5], [11]] };
  user.attacks = [
    {
      id: "units",
      name: "单位",
      cost: [],
      damage: 60,
      damageExpr: {
        kind: "mul",
        factor: 30,
        expr: { kind: "attached_energy_units", scope: "self", attribute: 5 },
      },
    },
    {
      id: "stadium",
      name: "场地",
      cost: [],
      damage: 80,
      damageExpr: { kind: "if", cond: { kind: "own_stadium" }, then: { kind: "const", value: 80 } },
    },
  ];
  const ready = attach(opening(c), "cn:30002");
  expect(trace(attack(cycle(ready), "units")).D1).toBe(120);
  expect(trace(attack(cycle(stadium(ready, "cn:11005")), "stadium")).D1).toBe(160);
  expect(trace(attack(pass(stadium(pass(ready), "cn:11005")), "stadium")).D1).toBe(80);
});
it("skips weakness separately from piercing defensive modifiers and damage prevention", () => {
  const c = config(
    ["cn:31030"],
    ["cn:9100", "cn:30016"],
    [],
    [
      {
        kind: "modifier",
        side: "self",
        modifier: {
          scope: "entity",
          kind: "damage_in",
          duration: "until_end_of_opponent_next_turn",
          value: -20,
        },
      },
    ],
  );
  const user = lookup(c.content, "cn:31030"),
    rival = lookup(c.content, "cn:9100");
  if (user.category !== "pokemon" || rival.category !== "pokemon") throw Error("forms");
  rival.hp = 300;
  rival.weakness = { attribute: user.attribute, factor: 2 };
  rival.resistance = { attribute: user.attribute, amount: 30 };
  user.attacks = [
    { id: "ignore", name: "无视", cost: [], damage: 110, ignore: { weakness: true } },
    { id: "pierce", name: "贯穿", cost: [], damage: 50, ignore: { defenderEffects: true } },
  ];
  expect(trace(attack(cycle(opening(c)), "ignore"))).toMatchObject({ D3: null, D4: 80, D6: 80 });
  expect(trace(attack(pass(use(pass(opening(c)))), "ignore"))).toMatchObject({ D5: 60, D6: 60 });
  rival.protections = { preventAttackDamage: true };
  expect(trace(attack(pass(use(pass(opening(c)))), "pierce"))).toMatchObject({
    D3: 100,
    D4: 70,
    D6: 70,
  });
});
