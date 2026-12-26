import { expect, test } from "vitest";
import { attack } from "../src/package/schema-slots.js";
import { effectNode } from "../src/package/schema-effects.js";

const discard = {
  kind: "discard_attached_energy",
  target: "board",
  attribute: 4,
  count: "any",
};
const move = {
  id: "hit",
  name: "hit",
  damage: 0,
  cost: [4, 4],
  preDamageEffect: [discard],
  preDamageCount: { step: 0, per: 60 },
};
test("accepts actual discard counting, exact source attachment and source counter placement", () => {
  expect(attack.parse(move)).toEqual(move);
  const behaviorMove = {
    ...move,
    preDamageEffect: [{ kind: "behavior", id: "test.count-producing-behavior" }],
  };
  expect(attack.parse(behaviorMove)).toEqual(behaviorMove);
  expect(effectNode.parse(discard)).toEqual(discard);
  const attach = { kind: "attach_deck_energy", max: 1, attribute: 4, toSource: true };
  expect(effectNode.parse(attach)).toEqual(attach);
  const counter = { kind: "place_counter", count: 2, target: "source" };
  expect(effectNode.parse(counter)).toEqual(counter);
  expect(
    attack.parse({
      id: "bench",
      name: "bench",
      cost: [],
      damage: 120,
      targets: { benchDamage: 40, count: 2 },
    }),
  ).toMatchObject({ targets: { benchDamage: 40, count: 2 } });
});

test.each([{ target: "opponent" }, { count: 2 }, { count: "unknown" }, { attribute: 12 }])(
  "rejects malformed attached Energy discard %o",
  (patch) => {
    expect(effectNode.safeParse({ ...discard, ...patch }).success).toBe(false);
  },
);

test.each([
  { preDamageCount: { step: 1, per: 60 } },
  { preDamageCount: { step: -1, per: 60 } },
  { preDamageCount: { step: 0, per: 15 } },
  { preDamageCount: { step: 0, per: 0 } },
  { preDamageEffect: [{ kind: "heal", target: "active", amount: "all" }] },
  { damageExpr: { kind: "const", value: 10 } },
  { discardTopDamage: { count: 2, perEnergy: 10 } },
])("rejects invalid count consumers %o", (patch) => {
  expect(attack.safeParse({ ...move, ...patch }).success).toBe(false);
});
