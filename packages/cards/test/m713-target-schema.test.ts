import { expect, test } from "vitest";
import { attack } from "../src/package/schema-slots.js";

const predicate = {
  kind: "all",
  predicates: [
    { kind: "hasDamageCounters", value: true },
    { kind: "hasTrait", value: "ex" },
  ],
};
const move = { id: "probe", name: "Probe", damage: 50, cost: [] };
const targetSpecs = [
  { zone: "any_opponent", count: 2, predicate },
  { benchDamage: 30, all: true, predicate },
  { extraEnergy: { cost: [4], damage: 30, targetCount: 2 }, predicate },
];
test.each(targetSpecs)(
  "validates target predicate in each existing targets shape (%j)",
  (targets) => {
    const raw = { ...move, targets };
    expect(attack.parse(raw)).toEqual(raw);
    expect(
      attack.safeParse({ ...move, targets: { ...targets, predicate: { kind: "invalid" } } })
        .success,
    ).toBe(false);
  },
);
test("attack predicate remains nested and cannot alter the attack top-level surface", () => {
  expect(attack.safeParse({ ...move, predicate }).success).toBe(false);
});
