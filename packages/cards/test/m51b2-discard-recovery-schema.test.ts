import { expect, test } from "vitest";
import { definition, effectNode } from "../src/package/definition.js";

const card = {
  gameplayId: "trainer",
  definitionId: "trainer.v1",
  category: "trainer",
  subtype: "supporter",
  name: "Trainer",
  requires: "none",
  effect: [],
};

test("the discard recovery definition is generic and bounded", () => {
  const valid = { ...card, discardRecovery: { discardCost: 2, excludeSameName: true } };
  expect(definition.safeParse(valid).success).toBe(true);
  expect(definition.safeParse({ ...card, discardRecovery: { discardCost: 1 } }).success).toBe(true);
  for (const discardCost of [0, -1, 1.5, 61, "2"]) {
    expect(definition.safeParse({ ...card, discardRecovery: { discardCost } }).success).toBe(false);
  }
  for (const discardRecovery of [
    { excludeSameName: true },
    { discardCost: 2, excludeSameName: "yes" },
    { discardCost: 2, executable: true },
  ]) {
    expect(definition.safeParse({ ...card, discardRecovery }).success).toBe(false);
  }
  expect(effectNode.safeParse({ kind: "discard_recovery" }).success).toBe(false);
});
