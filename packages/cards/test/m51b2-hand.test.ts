import { expect, test } from "vitest";
import { effectNode } from "../src/package/schema-effects.js";
import { cardPredicate } from "../src/package/schema-primitives.js";

test("G18 validates typed trainer subtypes and nested special Energy predicates", () => {
  const predicate = {
    kind: "any",
    predicates: [
      { kind: "subtype", value: "pokemon_tool" },
      { kind: "subtype", value: "stadium" },
      {
        kind: "all",
        predicates: [
          { kind: "category", value: "energy" },
          { kind: "basic", value: false },
        ],
      },
    ],
  };
  const node = { kind: "inspect_hand", destination: "discard", predicate, max: 2 };
  expect(effectNode.parse(node)).toEqual(node);
  expect(effectNode.safeParse({ ...node, max: 0 }).success).toBe(false);
  expect(effectNode.safeParse({ ...node, predicate: undefined }).success).toBe(false);
  expect(cardPredicate.safeParse({ kind: "subtype", value: "tool" }).success).toBe(false);
});

test("G20 validates mutually exclusive fixed/ranged discard shapes and filtered choices", () => {
  const fixed = { kind: "move_hand", destination: "discard", count: 2, side: "opponent" };
  const range = { kind: "move_hand", destination: "discard", min: 1, max: 3 };
  expect(effectNode.parse(fixed)).toEqual(fixed);
  expect(effectNode.parse(range)).toEqual(range);
  for (const shape of [
    { count: 1, min: 1, max: 2 },
    { min: 4, max: 3 },
    { min: -1, max: 3 },
    { min: 1 },
    { max: 3 },
    {},
  ])
    expect(
      effectNode.safeParse({ kind: "move_hand", destination: "discard", ...shape }).success,
    ).toBe(false);
  const choice = {
    kind: "choose",
    onlyAvailable: true,
    branches: [[range], [{ kind: "switch_active", side: "opponent", target: "bench" }]],
  };
  expect(effectNode.parse(choice)).toEqual(choice);
  expect(effectNode.safeParse({ ...choice, orderAll: true }).success).toBe(false);
});

test("Filtered choices reject unknown first operations rather than silently offer them", () => {
  const choice = {
    kind: "choose",
    onlyAvailable: true,
    branches: [[{ kind: "attach_deck_energy", max: 1 }]],
  };
  expect(effectNode.safeParse(choice).success).toBe(false);
  expect(effectNode.safeParse({ ...choice, onlyAvailable: false }).success).toBe(true);
  expect(effectNode.safeParse({ ...choice, branches: [[]] }).success).toBe(false);
  const supported = {
    kind: "choose",
    onlyAvailable: true,
    branches: [
      [
        {
          kind: "sequence",
          nodes: [
            { kind: "move_hand", destination: "discard", min: 1, max: 3 },
            { kind: "draw_cards", count: { untilHand: 5 } },
          ],
        },
      ],
    ],
  };
  expect(effectNode.parse(supported)).toEqual(supported);
});
