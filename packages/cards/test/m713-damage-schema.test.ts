import { expect, test } from "vitest";
import { effectNode } from "../src/package/schema-effects.js";

const modifier = {
  kind: "modifier",
  side: "self",
  modifier: {
    scope: "seat",
    kind: "damage_in",
    duration: "until_end_of_opponent_next_turn",
    value: -30,
    filter: {
      opponentAttackOnly: true,
      attackerPredicate: { kind: "basic", value: true },
    },
  },
};

test("M7.13 accepts typed temporary damage filters and rejects malformed input", () => {
  expect(effectNode.parse(modifier)).toEqual(modifier);
  for (const filter of [
    { attackerPredicate: { kind: "basic", value: 1 } },
    { opponentAttackOnly: "yes" },
    { opponentAttackOnly: true, attacker: { kind: "basic", value: true } },
  ]) {
    expect(
      effectNode.safeParse({ ...modifier, modifier: { ...modifier.modifier, filter } }).success,
    ).toBe(false);
  }
});
