import { expect, test } from "vitest";
import { Energy, type AttackSlotDefinition, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, identity } from "./duel.js";
import { attach, dummy, G, hit, pass, special, testGame, play, check } from "./m71-fixture.js";

import { equip, evolve, item, prize, promote, field } from "./m710-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const attacker = (name: string, fields: Partial<AttackSlotDefinition>) =>
  basic(name, { hp: 600, attacks: [{ id: "hit", name: "hit", cost: [], damage: 20, ...fields }] });
const damage = (fields: Partial<AttackSlotDefinition>, opts: Parameters<typeof testGame>[2] = {}) =>
  testGame([attacker("attacker", fields)], [hit("hit")], opts).s.players.B.active!.damageCounters;
const bonus = (
  cond: Extract<NonNullable<AttackSlotDefinition["damageExpr"]>, { kind: "if" }>["cond"],
  value = 60,
): NonNullable<AttackSlotDefinition["damageExpr"]> => ({
  kind: "if",
  cond,
  then: { kind: "const", value },
});
test.each([false, true])(
  "defender effect penetration still respects weakness, pierce=%s",
  (pierce) => {
    const foe = basic("barrier", {
      hp: 600,
      weakness: { attribute: Energy.Psychic, factor: 2 },
      protections: { preventAttackDamage: true },
    });
    expect(damage({ ignore: { defenderEffects: pierce } }, { B: [foe] })).toBe(pierce ? 4 : 0);
    expect(damage({ ignore: { defenderEffects: pierce, weakness: true } }, { B: [foe] })).toBe(
      pierce ? 2 : 0,
    );
  },
);
test("energy damage counts provided units and typed units rather than physical cards", () => {
  for (const attribute of [undefined, Energy.Grass, Energy.Water]) {
    const move = attacker("energy user", {
      damage: 0,
      damageExpr: {
        kind: "mul",
        factor: 20,
        expr: {
          kind: "attached_energy_units",
          scope: "self",
          ...(attribute === undefined ? {} : { attribute }),
        },
      },
    });
    const n = (energies: CardDefinition[]) =>
      testGame(
        [move, ...energies],
        [...energies.flatMap((e, i) => (i ? [pass, pass, attach(e)] : [attach(e)])), hit("hit")],
      ).s.players.B.active!.damageCounters;
    expect(n([])).toBe(0);
    expect(n([G, special])).toBe(attribute === Energy.Water ? 0 : 8);
  }
});
test("effective retreat and additive/subtractive counter multipliers use current board", () => {
  expect(
    damage(
      {
        damage: 0,
        damageExpr: {
          kind: "mul",
          factor: 20,
          expr: { kind: "effective_retreat", scope: "opponent_active" },
        },
      },
      { B: [basic("retreat", { retreat: 3 })] },
    ),
  ).toBe(6);
  const rival = attacker("retreat rival", { damage: 40 });
  const user = (factor: number) =>
    attacker("counter user", {
      damage: 100,
      damageExpr: { kind: "mul", factor, expr: { kind: "damage_counters", scope: "self" } },
    });
  for (const factor of [10, -20]) {
    const game = testGame([user(factor)], [pass, hit("hit"), hit("hit")], { B: [rival] });
    expect(game.s.players.B.active!.damageCounters).toBe(factor > 0 ? 14 : 2);
  }
});
test("board/defender conditions distinguish evolution, damage and attribute", () => {
  const evolves = basic("evolved", { basic: false, stage: "stage1", evolvesFrom: "pre", hp: 600 });
  const e = {
    kind: "opponent_active_matches",
    predicate: { kind: "attribute", value: Energy.Psychic },
  } as const;
  expect(damage({ damageExpr: bonus(e) })).toBe(8);
  expect(
    damage({ damageExpr: bonus(e) }, { B: [basic("wrong attribute", { attribute: Energy.Fire })] }),
  ).toBe(2);
  const move = attacker("wounded defender bonus", {
    damageExpr: bonus({
      kind: "opponent_active_matches",
      predicate: { kind: "hasDamageCounters", value: true },
    }),
  });
  expect(testGame([move], [hit("hit"), pass, hit("hit")]).s.players.B.active!.damageCounters).toBe(
    10,
  );
  const benchBonus = bonus({
    kind: "board_matches",
    side: "self",
    zone: "bench",
    predicate: { kind: "attribute", value: Energy.Metal },
  });
  const bench = basic("metal", { attribute: Energy.Metal });
  const user = attacker("bench bonus", { damageExpr: benchBonus });
  expect(testGame([user, bench], [hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
  expect(
    testGame([user, bench], [hit("hit")], { bench: { A: [1] } }).s.players.B.active!.damageCounters,
  ).toBe(8);
  const evolutionBonus = bonus({
    kind: "opponent_active_matches",
    predicate: {
      kind: "any",
      predicates: ["stage1", "stage2", "vstar", "vmax"].map((value) => ({ kind: "stage", value })),
    },
  } as Extract<NonNullable<AttackSlotDefinition["damageExpr"]>, { kind: "if" }>["cond"]);
  const striker = attacker("evolution bonus", { damageExpr: evolutionBonus });
  const pre = basic("pre", { hp: 600 });
  expect(
    testGame([striker], [hit("hit")], { B: [pre, evolves] }).s.players.B.active!.damageCounters,
  ).toBe(2);
  expect(
    testGame([striker], [pass, pass, pass, evolve(evolves), pass, hit("hit")], {
      B: [pre, evolves],
    }).s.players.B.active!.damageCounters,
  ).toBe(8);
});
test.each([0, 1, 2])("plus coin damage uses exactly %i heads", (heads) => {
  const tape = [heads > 0, heads > 1];
  expect(damage({ damage: 60, coin: { count: 2, per: 30 } }, { tape })).toBe(6 + 3 * heads);
  expect(
    damage(
      { damage: 50, coin: { count: "until_tails", per: 30 } },
      { tape: [...Array<boolean>(heads).fill(true), false] },
    ),
  ).toBe(5 + 3 * heads);
});
const tool: CardDefinition = {
  ...identity("tool"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
};
test("physical attachments count independently of provided units", () => {
  const src = (script: string) => attacker("source", { script });
  // Fixture attaches special energy through the public action, even if it supplies three units.
  const a = src("std.source-special-energy-90");
  expect(testGame([a, special], [hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
  expect(
    testGame([a, special], [attach(special), hit("hit")]).s.players.B.active!.damageCounters,
  ).toBe(11);
  const own = src("std.source-tool-80");
  expect(testGame([own, tool], [hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
  expect(testGame([own, tool], [equip(tool), hit("hit")]).s.players.B.active!.damageCounters).toBe(
    10,
  );
  const all = src("std.own-tools-per-30");
  expect(
    testGame([all, dummy, tool, tool], [hit("hit")], { bench: { A: [1] } }).s.players.B.active!
      .damageCounters,
  ).toBe(2);
  expect(
    testGame([all, dummy, tool, tool], [equip(tool), equip(tool, 1), hit("hit")], {
      bench: { A: [1] },
    }).s.players.B.active!.damageCounters,
  ).toBe(8);
  const opposing = src("std.defender-tool-80");
  expect(
    testGame([opposing], [pass, equip(tool), pass, hit("hit")], { B: [dummy, tool] }).s.players.B
      .active!.damageCounters,
  ).toBe(10);
  expect(
    testGame([opposing], [hit("hit")], { B: [dummy, tool] }).s.players.B.active!.damageCounters,
  ).toBe(2);
});
test("status bonus applies at D1 and is absent on a healthy foe", () => {
  const move = attacker("poison-active", {
    script: "std.defender-poison-60",
    a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
  });
  const g = testGame([move], [hit("hit"), pass, hit("hit")]);
  expect(g.s.players.B.active!.damageCounters).toBe(13);
  expect(damage({ script: "std.defender-poison-60" })).toBe(2);
});
test("defender counter script adds at D1 before weakness", () => {
  const move = attacker("counter foe bonus", { damage: 20, script: "std.defender-counters-20" });
  const g = testGame([move], [hit("hit"), pass, hit("hit")]);
  expect(g.s.players.B.active!.damageCounters).toBe(8);
});

test.each([true, false])(
  "last opponent turn discriminates attack damage from effect counters (%s)",
  (direct) => {
    const user = attacker("revenge", {
      damageExpr: bonus({ kind: "lost_on_last_opponent_turn", byAttackDamage: true }, 90),
      script: "std.prize-behind-80",
    });
    const weak = basic("weak", { hp: 10 });
    const foe = attacker(
      "foe",
      direct
        ? { damage: 10 }
        : { damage: 0, a5Effect: [{ kind: "allocate_damage_counters", total: 1, zone: "board" }] },
    );
    const game = testGame(
      [weak, user],
      [
        pass,
        hit("hit"),
        ...(!direct
          ? ([
              { decide: ["B", { kind: "allocate_counters", allocations: [1, 0] }] },
            ] satisfies ScenarioStep[])
          : []),
        prize("B"),
        promote("A"),
        check((s) => expect(s.previousTurn?.knockouts[0]?.byAttackDamage).toBe(direct)),
        hit("hit"),
      ],
      { B: [foe], bench: { A: [1] } },
    );
    expect(game.s.players.B.active!.damageCounters).toBe(direct ? 19 : 10);
  },
);

test.each([
  ["std.defender-burn-40", "burn", 6],
  ["std.defender-confusion-90", "confusion", 11],
  ["std.defender-condition-70", "paralysis", 9],
] as const)(
  "status-specific %s only applies when the status is present",
  (script, kind, result) => {
    const status = item("apply " + kind, { kind: "condition", side: "opponent", spec: { kind } });
    const user = attacker("status user", { script });
    expect(testGame([user, status], [hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
    expect(
      testGame([user, status], [play(status), hit("hit")], { tape: [false] }).s.players.B.active!
        .damageCounters,
    ).toBe(kind === "burn" ? result + 2 : result);
  },
);
test("self status bonus, own stadium, energy requirement and wounded self use independent tests", () => {
  const sleep = item("self poison", { kind: "condition", side: "self", spec: { kind: "poison" } });
  const user = attacker("self condition", { script: "std.source-condition-160" });
  expect(testGame([user, sleep], [hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
  expect(
    testGame([user, sleep], [play(sleep), hit("hit")]).s.players.B.active!.damageCounters,
  ).toBe(18);
  const stadium: CardDefinition = {
    ...identity("stadium"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
  };
  const st = attacker("stadium bonus", { damageExpr: bonus({ kind: "own_stadium" }) });
  expect(
    testGame([st, stadium], [field(stadium), hit("hit")]).s.players.B.active!.damageCounters,
  ).toBe(8);
  expect(
    testGame([st], [pass, field(stadium), pass, hit("hit")], { B: [dummy, stadium] }).s.players.B
      .active!.damageCounters,
  ).toBe(2);
  const e = attacker("energy minimum", {
    damageExpr: bonus({
      kind: "gte",
      min: 2,
      expr: { kind: "attached_energy_units", scope: "self", attribute: Energy.Grass },
    }),
  });
  expect(testGame([e, G], [attach(G), hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
  expect(
    testGame([e, special], [attach(special), hit("hit")]).s.players.B.active!.damageCounters,
  ).toBe(8);
  const injured = attacker("wound bonus", {
    damageExpr: bonus({ kind: "gte", min: 1, expr: { kind: "damage_counters", scope: "self" } }),
  });
  expect(testGame([injured], [hit("hit")]).s.players.B.active!.damageCounters).toBe(2);
  expect(
    testGame([injured], [pass, hit("hit"), hit("hit")]).s.players.B.active!.damageCounters,
  ).toBe(8);
});
test("bench injury bonus never counts the injured active", () => {
  const user = attacker("bench injury bonus", {
    damageExpr: bonus({
      kind: "board_matches",
      side: "self",
      zone: "bench",
      predicate: { kind: "hasDamageCounters", value: true },
    }),
  });
  const sweeper = attacker("rival sweep", { targets: { benchDamage: 20, all: true } });
  expect(
    testGame([user], [pass, hit("hit"), hit("hit")], { B: [sweeper] }).s.players.B.active!
      .damageCounters,
  ).toBe(2);
  expect(
    testGame([user, dummy], [pass, hit("hit"), hit("hit")], { B: [sweeper], bench: { A: [1] } }).s
      .players.B.active!.damageCounters,
  ).toBe(8);
});
