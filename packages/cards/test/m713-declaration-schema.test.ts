import { expect, test } from "vitest";
import { effectNode } from "../src/package/schema-effects.js";
const modifier = {
  kind: "modifier",
  side: "opponent",
  modifier: {
    scope: "entity",
    kind: "attack_coin_flip",
    duration: "until_end_of_opponent_next_turn",
    value: 1,
  },
};
test("entity-timed declaration check parses but unsafe scope/duration/value do not", () => {
  expect(effectNode.parse(modifier)).toEqual(modifier);
  for (const invalid of [{ scope: "seat" }, { duration: "while_in_play" }, { value: 0 }]) {
    expect(
      effectNode.safeParse({ ...modifier, modifier: { ...modifier.modifier, ...invalid } }).success,
    ).toBe(false);
  }
});
