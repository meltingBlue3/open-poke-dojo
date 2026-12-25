import { expect, test } from "vitest";
import { effectNode } from "../src/package/schema-effects.js";

const predicate = {
  kind: "all",
  predicates: [
    { kind: "category", value: "pokemon" },
    {
      kind: "any",
      predicates: [
        { kind: "attribute", value: 4 },
        { kind: "attribute", value: 10 },
      ],
    },
  ],
};
test.each([
  { kind: "search_deck", buckets: ["pokemon", "supporter"], reveal: true },
  { kind: "search_deck", max: 3, predicate, reveal: true },
  { kind: "search_deck", filter: "bench_basic", max: 1, predicate },
  {
    kind: "look_top",
    count: 7,
    predicate: { kind: "category", value: "energy" },
    remainderDestination: "deck_shuffle",
  },
])("round-trips orthogonal search forms %o", (node) => {
  expect(effectNode.parse(node)).toEqual(node);
});
test.each([
  { kind: "search_deck", buckets: ["pokemon", "pokemon"] },
  { kind: "search_deck", buckets: ["pokemon", "water_pokemon"] },
  { kind: "search_deck", buckets: ["pokemon", "evolution"] },
  { kind: "search_deck", buckets: ["pokemon", "supporter"], max: 1 },
  { kind: "search_deck", max: 1, predicate: { kind: "attribute", value: 12 } },
  { kind: "look_top", count: 7, predicate: { kind: "category", value: "unsupported" } },
  { kind: "look_top", count: 1, pickCount: 2, predicate },
])("rejects invalid search declaration %o", (node) => {
  expect(effectNode.safeParse(node).success).toBe(false);
});

test("rejects an impossible explicit selection minimum and accepts valid boundary", () => {
  const node = { kind: "select_cards", zone: "hand", min: 2, max: 1 };
  expect(effectNode.safeParse(node).success).toBe(false);
  expect(effectNode.safeParse({ ...node, min: 1 }).success).toBe(true);
});
