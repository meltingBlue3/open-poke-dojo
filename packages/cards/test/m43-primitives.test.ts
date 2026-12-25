import { expect, test } from "vitest";
import { attack } from "../src/package/schema-slots.js";
import { effectNode } from "../src/package/schema-effects.js";

const move = { id: "hit", name: "hit", damage: 10, cost: [4] };
const extra = { cost: [4], damage: 30, targetCount: 2, traits: ["V"] };
test("accepts energy-gated bench damage without opting historical attacks into it", () => {
  expect(attack.parse({ ...move, extraEnergyBenchDamage: extra })).toEqual({
    ...move,
    extraEnergyBenchDamage: extra,
  });
  expect(attack.parse(move)).toEqual(move);
});
test.each([
  { cost: [] },
  { cost: [12] },
  { damage: 0 },
  { damage: -10 },
  { damage: 15 },
  { damage: 20.5 },
  { targetCount: 0 },
  { targetCount: 10 },
  { traits: ["unknown"] },
])("rejects malformed conditional damage %o", (patch) => {
  expect(
    attack.safeParse({ ...move, extraEnergyBenchDamage: { ...extra, ...patch } }).success,
  ).toBe(false);
});
test.each([
  { benchDamage: 30 },
  { damageTarget: "opponent_bench" },
  { targetCount: 2 },
  { benchDamageTraits: ["V"] },
])("rejects ambiguous A4 targeting %o", (patch) => {
  expect(attack.safeParse({ ...move, extraEnergyBenchDamage: extra, ...patch }).success).toBe(
    false,
  );
});
test("validates both deck host filters, rejects malformed predicates and nonboolean allowZero", () => {
  const attach = {
    kind: "attach_deck_energy",
    max: 3,
    hostTrait: "V",
    hostPredicate: { kind: "hasTrait", value: "ex" },
  };
  expect(effectNode.parse(attach)).toEqual(attach);
  expect(
    effectNode.safeParse({ ...attach, hostPredicate: { kind: "hasTrait", value: "other" } })
      .success,
  ).toBe(false);
  const search = { kind: "search_deck", max: 2, upTo: true };
  expect(effectNode.parse(search)).toEqual(search);
  expect(effectNode.safeParse({ ...search, allowZero: 1 }).success).toBe(false);
  expect(effectNode.parse({ ...search, allowZero: true })).toEqual({ ...search, allowZero: true });
});
