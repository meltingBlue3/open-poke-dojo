import { expect, test } from "vitest";
import { Energy, type RuleTag, type AttackSlotDefinition } from "@open-poke-dojo/engine";
import { basic, identity, slot } from "./duel.js";
import { attach, check, dummy, hit, pass, testGame } from "./m71-fixture.js";

const attack = (damage: number, overrides: Partial<AttackSlotDefinition> = {}) => ({
  id: "strike",
  name: "strike",
  cost: [],
  damage,
  ...overrides,
});
const ability = (script: string) => basic(script, { hp: 100, abilities: [slot(script)] });

test.each([
  ["ex", false, false, 0],
  ["V", false, false, 0],
  ["VSTAR", false, false, 0],
  ["VMAX", false, false, 0],
  ["V-UNION", false, false, 0],
  ["GX", false, false, 3],
  ["ex", true, false, 3],
  ["ex", false, true, 3],
] as const)("rule-tag guard: %s pierce=%s suppressed=%s", (tag, pierce, suppressed, expected) => {
  const foe = basic("attacker", {
    ruleTags: [tag as RuleTag],
    abilities: suppressed ? [slot("gas")] : [],
    attacks: [
      attack(30, {
        ...(pierce ? { ignore: { defenderEffects: true } } : {}),
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion" } }],
      }),
    ],
  });
  const game = testGame([foe], [hit("strike")], { B: [ability("std.block-ex-v-damage")] });
  expect(game.s.players.B.active!.damageCounters).toBe(expected);
  expect(game.s.players.B.active!.conditions.exclusive?.kind).toBe("confusion");
});

test.each([false, true])("whole board reduction, suppressed=%s", (suppressed) => {
  const shield = basic("shield", {
    abilities: [
      {
        id: slot("guard").id,
        name: "guard",
        staticModifiers: [
          { kind: "damage_in", scope: "own_board", delta: -10, opponentAttackOnly: true },
        ],
      },
    ],
  });
  const attacker = basic("attacker", {
    abilities: suppressed ? [slot("gas")] : [],
    attacks: [attack(30, { targets: { benchDamage: 30, all: true } })],
  });
  const game = testGame([attacker], [hit("strike")], {
    B: [dummy, shield],
    bench: { B: [1] },
  });
  expect(game.s.players.B.active!.damageCounters).toBe(suppressed ? 3 : 2);
  expect(game.s.players.B.bench[0]!.damageCounters).toBe(suppressed ? 3 : 2);
});

test.each(["burn", "poison"] as const)("retaliation %s binds the original attacker", (kind) => {
  const retaliator = ability("std.retaliate-" + kind);
  const g = testGame([dummy], [hit("hit")], {
    B: [retaliator],
    tape: kind === "burn" ? [false] : [],
  });
  expect(g.s.players.A.active!.conditions[kind]).not.toBeNull();
  expect(g.s.players.A.active!.damageCounters).toBe(kind === "burn" ? 2 : 1);
  const harmless = basic("no damage", { attacks: [attack(0)] });
  const negative = testGame([harmless], [hit("strike")], { B: [retaliator] });
  expect(negative.s.players.A.active!.conditions[kind]).toBeNull();
  const suppressed = basic("suppressor", { abilities: [slot("gas")] });
  const blocked = testGame([suppressed], [hit("hit")], { B: [retaliator] });
  expect(blocked.s.players.A.active!.conditions[kind]).toBeNull();
});

test("retaliation checks ability protection from attached energy", () => {
  const energy = {
    ...identity("protected energy"),
    category: "energy" as const,
    basic: false,
    provides: [Energy.Psychic],
    energyProfile: { units: [[Energy.Psychic]], protectAbilities: true as const },
  };
  const game = testGame([dummy, energy], [attach(energy), hit("hit")], {
    B: [ability("std.retaliate-poison")],
  });
  expect(game.s.players.A.active!.conditions.poison).toBeNull();
});

test.each([false, true])("full HP survival is a native K2 response, prior damage=%s", (prior) => {
  const attacker = basic("heavy hitter", { attacks: [attack(10, { id: "small" }), attack(120)] });
  const defender = ability("survive");
  const game = testGame([attacker], [...(prior ? [hit("small"), pass] : []), hit("strike")], {
    B: [defender, dummy],
    bench: { B: [1] },
  });
  if (prior) {
    expect(game.s.events.some((e) => e.type === "survival")).toBe(false);
    expect(game.s.events.some((e) => e.type === "knockout")).toBe(true);
  } else {
    expect(game.s.players.B.active!.damageCounters).toBe(9);
    expect(game.s.events.some((e) => e.type === "survival")).toBe(true);
  }
});

test.each([false, true])("heal reads D6, not printed damage; prevented=%s", (prevented) => {
  const source = basic("drain", {
    ruleTags: ["ex"],
    hp: 150,
    attacks: [
      attack(30, { a5Effect: [{ kind: "behavior", id: "std.heal-actual-active-damage" }] }),
    ],
  });
  const target = basic("target", {
    hp: 150,
    abilities: prevented
      ? [slot("std.block-ex-v-damage")]
      : [
          {
            id: slot("reduce").id,
            name: "reduce",
            staticModifiers: [{ kind: "damage_in", scope: "self", delta: -20 }],
          },
        ],
    attacks: [attack(60, { id: "hit" })],
  });
  const g = testGame(
    [source],
    [
      pass,
      hit("hit"),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(6);
      }),
      hit("strike"),
    ],
    { B: [target] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(prevented ? 6 : 5);
  expect(g.s.players.B.active!.damageCounters).toBe(prevented ? 0 : 1);
});

test.each([false, true])("cover protects only effects, suppression=%s", (suppressed) => {
  const attacker = basic("cover check", {
    abilities: suppressed ? [slot("gas")] : [],
    attacks: [
      attack(30, { a5Effect: [{ kind: "allocate_damage_counters", zone: "board", total: 2 }] }),
    ],
  });
  const g = testGame(
    [attacker],
    [hit("strike"), { decide: ["A", { kind: "allocate_counters", allocations: [2] }] }],
    { B: [ability("std.cover-protection")] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(suppressed ? 5 : 3);
});
test("damage immunity does not prevent placement of counters", () => {
  const attacker = basic("ex counter attack", {
    ruleTags: ["ex"],
    attacks: [
      attack(30, { a5Effect: [{ kind: "allocate_damage_counters", zone: "board", total: 2 }] }),
    ],
  });
  const g = testGame(
    [attacker],
    [hit("strike"), { decide: ["A", { kind: "allocate_counters", allocations: [2] }] }],
    { B: [ability("std.block-ex-v-damage")] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
test("retaliation still happens if the defender is lethally hit", () => {
  const attacker = basic("lethal", { attacks: [attack(150)] });
  const g = testGame([attacker], [hit("strike")], {
    B: [ability("std.retaliate-poison"), dummy],
    bench: { B: [1] },
  });
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(true);
});
test("retaliation does not poison a replacement Active when the attacker moves to Bench", () => {
  const attacker = basic("switch away", {
    attacks: [
      attack(30, {
        a5Effect: [{ kind: "switch_active", side: "self", target: "active" }],
      }),
    ],
  });
  const g = testGame(
    [attacker, dummy],
    [
      hit("strike"),
      { promptDecide: ["A", (p) => ({ kind: "select_target", target: String(p.options[0]) })] },
    ],
    { B: [ability("std.retaliate-poison")], bench: { A: [1] } },
  );
  expect(g.s.players.A.active!.conditions.poison).toBeNull();
  expect(g.s.players.A.bench[0]!.conditions.poison).toBeNull();
});
