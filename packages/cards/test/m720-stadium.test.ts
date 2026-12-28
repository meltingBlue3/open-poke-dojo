import { expect, test } from "vitest";
import { staticModifier } from "../src/package/schema-primitives.js";

test("both_boards is valid for incoming damage and does not broaden outgoing damage", () => {
  const reduction = {
    kind: "damage_in",
    scope: "both_boards",
    delta: -30,
    defender: { kind: "attribute", value: 1 },
    opponentAttackOnly: true,
  };
  expect(staticModifier.parse(reduction)).toEqual(reduction);
  for (const invalid of [
    { ...reduction, scope: "opponent_board" },
    { ...reduction, delta: -1.5 },
    { ...reduction, delta: -10001 },
    { ...reduction, opponentAttackOnly: 1 },
    { kind: "damage_out", scope: "both_boards", amount: 30 },
  ])
    expect(staticModifier.safeParse(invalid).success).toBe(false);
});
