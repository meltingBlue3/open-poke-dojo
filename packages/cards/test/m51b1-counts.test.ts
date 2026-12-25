import { expect, test } from "vitest";
import { attack } from "../src/package/schema-slots.js";
import { effectNode } from "../src/package/schema-effects.js";
import { cardPredicate, staticModifier, valueExpr } from "../src/package/schema-primitives.js";

test("G02, G03 and G06 validate recursive typed count expressions", () => {
  const zone = {
    kind: "zone_cards",
    side: "opponent",
    zone: "discard",
    predicate: { kind: "name", value: "Named" },
  };
  const board = {
    kind: "board_count",
    side: "self",
    zone: "bench",
    predicate: {
      kind: "all",
      predicates: [
        { kind: "attribute", value: 4 },
        { kind: "hasDamageCounters", value: true },
      ],
    },
  };
  const units = { kind: "attached_energy_units", scope: "opponent_board", attribute: 4 };
  expect(valueExpr.parse({ kind: "add", terms: [zone, board, units] })).toEqual({
    kind: "add",
    terms: [zone, board, units],
  });
  expect(valueExpr.safeParse({ ...zone, side: "both" }).success).toBe(false);
  expect(valueExpr.safeParse({ ...zone, zone: "bench" }).success).toBe(false);
  expect(valueExpr.safeParse({ ...board, zone: "hand" }).success).toBe(false);
  expect(cardPredicate.safeParse({ kind: "hasDamageCounters", value: 1 }).success).toBe(false);
});

test("G05 explicit immunity lists must be valid and nonempty", () => {
  const base = { kind: "immune_conditions", scope: "self" };
  expect(staticModifier.parse({ ...base, conditions: ["paralysis"] })).toMatchObject({
    ...base,
    conditions: ["paralysis"],
  });
  for (const conditions of [[], ["paralysis", "paralysis"], ["unrecognized"]])
    expect(staticModifier.safeParse({ ...base, conditions }).success).toBe(false);
});

test("automatic bench damage cannot coexist with manual recipient count or another targeting mode", () => {
  const move = { id: "spread", name: "Spread", cost: [7], damage: 10 };
  expect(attack.parse({ ...move, benchDamage: 10, benchDamageAll: true })).toMatchObject({
    benchDamage: 10,
    benchDamageAll: true,
  });
  for (const extra of [
    { benchDamageAll: true },
    { benchDamage: 10, benchDamageAll: true, targetCount: 2 },
    { damageTarget: "opponent_bench", benchDamageAll: true },
  ])
    expect(attack.safeParse({ ...move, ...extra }).success).toBe(false);
});

test("G06 board_matches conditions use bounded predicate trees and valid sides in EffectNode", () => {
  const condition = {
    kind: "board_matches",
    side: "self",
    zone: "bench",
    predicate: { kind: "hasDamageCounters", value: true },
  };
  const n = { kind: "conditional", condition, then: [{ kind: "shuffle_deck" }] };
  expect(effectNode.parse(n)).toEqual(n);
  expect(effectNode.safeParse({ ...n, condition: { ...condition, side: "both" } }).success).toBe(
    false,
  );
  expect(effectNode.parse({ ...n, condition: "has_hand" })).toMatchObject({
    condition: "has_hand",
  });
});
