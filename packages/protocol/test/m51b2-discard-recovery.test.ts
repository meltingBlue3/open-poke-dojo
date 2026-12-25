import { expect, test } from "vitest";
import { ActionSchema } from "../src/battle.js";
test("discard recovery transports only the public own-discard index", () => {
  expect(ActionSchema.parse({ kind: "recover_discard", index: 1 })).toEqual({
    kind: "recover_discard",
    index: 1,
  });
  for (const index of [-1, 1.1, "1", undefined]) {
    expect(ActionSchema.safeParse({ kind: "recover_discard", index }).success).toBe(false);
  }
  expect(ActionSchema.safeParse({ kind: "recover_discard", index: 0, seat: "B" }).success).toBe(
    false,
  );
});
