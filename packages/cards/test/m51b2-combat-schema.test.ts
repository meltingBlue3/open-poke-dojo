import { expect, test } from "vitest";
import { attack } from "../src/package/schema-slots.js";
import { definition } from "../src/package/definition.js";

const move = { id: "x", name: "X", damage: 30, cost: [1, 11, 11] };
test("G01 alternate cost and G11 coin damage parse as optional declarations", () => {
  const alternate = { ...move, alternateCost: { when: "moved_to_active_this_turn", cost: [1] } };
  const coin = { ...move, coin: { count: "until_tails" as const, per: 30 } };
  expect(attack.parse(alternate)).toEqual(alternate);
  expect(attack.parse(coin)).toEqual(coin);
});
test.each([
  { alternateCost: { when: "wrong", cost: [1] } },
  { alternateCost: { when: "moved_to_active_this_turn", cost: [999] } },
  {
    alternateCost: { when: "moved_to_active_this_turn", cost: [1] },
    altCostIfOpponentTrait: { trait: "V", cost: [1] },
  },
  { coin: { count: "until_tails" as const, per: 0 } },
  { coin: { count: "until_tails" as const, per: 15 } },
  { coin: { count: "until_tails" as const, per: 20 }, failOnTails: true },
  { coin: { count: "until_tails" as const, per: 20 }, damageExpr: { kind: "const", value: 10 } },
])("rejects invalid alternative or conflicting coin damage %o", (patch) => {
  expect(attack.safeParse({ ...move, ...patch }).success).toBe(false);
});
const card = {
  gameplayId: "x",
  definitionId: "x.v1",
  name: "X",
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
  onActiveAttackDamage: [{ kind: "move_hand", destination: "discard", side: "opponent", count: 1 }],
};
test("G17 declares a Tool response using existing opponent hand discard", () => {
  expect(definition.parse(card)).toEqual(card);
  expect(definition.safeParse({ ...card, subtype: "item" }).success).toBe(false);
  expect(
    definition.safeParse({
      ...card,
      onActiveAttackDamage: [
        { kind: "sequence", nodes: [{ kind: "draw_cards", side: "self", count: 1 }] },
      ],
    }).success,
  ).toBe(true);
  expect(
    definition.safeParse({
      ...card,
      onActiveAttackDamage: [
        { kind: "move_hand", destination: "discard", side: "opponent", count: 0 },
      ],
    }).success,
  ).toBe(false);
});

const responseEnergy = {
  gameplayId: "response",
  definitionId: "response.v1",
  name: "Response",
  category: "energy",
  basic: false,
  energyProfile: { units: [[5]], onActiveAttackDamageAttribute: 5 },
  onActiveAttackDamage: [{ kind: "place_counter", count: 2 }],
};
test("special Energy attack response profile is attribute-gated with a nonempty response", () => {
  expect(definition.parse(responseEnergy)).toEqual(responseEnergy);
  expect(definition.safeParse({ ...responseEnergy, basic: true }).success).toBe(false);
  expect(definition.safeParse({ ...responseEnergy, onActiveAttackDamage: [] }).success).toBe(false);
  expect(definition.safeParse({ ...responseEnergy, energyProfile: { units: [[5]] } }).success).toBe(
    false,
  );
  expect(definition.safeParse({ ...responseEnergy, onActiveAttackDamage: undefined }).success).toBe(
    false,
  );
  expect(
    definition.safeParse({
      ...responseEnergy,
      energyProfile: { units: [[5]], onActiveAttackDamageAttribute: 999 },
    }).success,
  ).toBe(false);
});
