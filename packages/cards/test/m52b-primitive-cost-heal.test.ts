import { expect, test } from "vitest";
import { validCosts, type EffectNode } from "@open-poke-dojo/engine";
import { effectNode } from "../src/package/schema-effects.js";
import { definition } from "../src/package/definition.js";

const predicate = { kind: "hasAttackName", value: "Test attack" } as const;
const cost = { kind: "pay_discard_cost", count: 1, predicate } as const;
const trainer = {
  category: "trainer",
  subtype: "item",
  requires: "none",
  gameplayId: "test-item",
  definitionId: "test-item.v1",
  name: "Test item",
};

test("predicate cost can precede unrestricted cost, but restricted overlaps require explicit assignment", () => {
  const unrestricted = { kind: "pay_discard_cost", count: 1 } as const;
  const restricted = { ...unrestricted, filter: "energy" as const };
  const check = (effect: EffectNode[]) => {
    expect(definition.safeParse({ ...trainer, effect }).success).toBe(validCosts(effect));
    return validCosts(effect);
  };
  expect(effectNode.parse(cost)).toEqual(cost);
  expect(effectNode.parse({ ...cost, kind: "pay_discard_cost", destination: "lost_zone" })).toEqual(
    {
      ...cost,
      kind: "pay_discard_cost",
      destination: "lost_zone",
    },
  );
  expect(effectNode.safeParse({ ...cost, filter: "energy" }).success).toBe(false);
  expect(check([cost, unrestricted])).toBe(true);
  expect(check([unrestricted, cost])).toBe(false);
  expect(check([restricted, cost])).toBe(false);
  expect(check([cost, restricted])).toBe(false);
  expect(check([cost, cost])).toBe(false);
  expect(check([restricted, unrestricted])).toBe(true);
});

test("quantitative heal admits only positive multiples of ten on authorized targets", () => {
  const heal = { kind: "heal", target: "source", amount: 20 };
  expect(effectNode.parse(heal)).toEqual(heal);
  expect(effectNode.parse({ ...heal, target: "own_board" })).toEqual({
    ...heal,
    target: "own_board",
  });
  for (const amount of [0, -10, 11, 20.5])
    expect(effectNode.safeParse({ ...heal, amount }).success).toBe(false);
  expect(effectNode.safeParse({ ...heal, target: "opponent_active" }).success).toBe(false);
});
