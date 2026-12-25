import { expect, test } from "vitest";
import { effectNode } from "../src/package/schema-effects.js";

const predicate = { kind: "attribute", value: 4 };
test.each([
  { kind: "search_deck", max: 1, filter: "supporter", reveal: true, destination: "deck_top" },
  {
    kind: "attach_deck_energy",
    max: 2,
    lookTop: 5,
    attribute: 4,
    hostZone: "bench",
    hostPredicate: predicate,
    remainderDestination: "deck_shuffle",
  },
  { kind: "attach_deck_energy", max: 1, attribute: 6, hostZone: "bench", revealTop: true },
  { kind: "look_top", count: 1, discardAndDraw: true },
])("valid deck destinations and choices %o", (node) =>
  expect(effectNode.parse(node)).toEqual(node),
);

test.each([
  { kind: "search_deck", max: 2, destination: "deck_top" },
  { kind: "search_deck", max: 1, filter: "bench_basic", destination: "deck_top" },
  { kind: "search_deck", max: 1, destination: "deck_top", reveal: false },
  { kind: "search_deck", buckets: ["supporter"], destination: "deck_top" },
  { kind: "attach_deck_energy", max: 6, lookTop: 5, remainderDestination: "deck_shuffle" },
  { kind: "attach_deck_energy", max: 2, remainderDestination: "deck_shuffle" },
  { kind: "attach_deck_energy", max: 1, revealTop: true },
  { kind: "attach_deck_energy", max: 2, attribute: 6, revealTop: true },
  { kind: "attach_deck_energy", max: 1, attribute: 6, revealTop: true, lookTop: 1 },
  { kind: "attach_deck_energy", max: 1, hostZone: "bench", toSource: true },
  { kind: "look_top", count: 2, discardAndDraw: true },
  { kind: "look_top", count: 1, discardAndDraw: true, filter: "supporter" },
  { kind: "look_top", count: 1, discardAndDraw: true, remainderDestination: "discard" },
])("invalid contradictory deck destinations and choices %o", (node) =>
  expect(effectNode.safeParse(node).success).toBe(false),
);
