import { expect, test } from "vitest";
import { ActionSchema } from "../src/battle-command-schema.js";
const base = { kind: "card_action", scriptId: "discard.recover", sourceRef: "discard-A-4-1" };
test("card actions accept only bounded public positions and typed targets", () => {
  expect(ActionSchema.parse(base)).toEqual(base);
  expect(ActionSchema.parse({ ...base, targets: [0, 1] })).toEqual({ ...base, targets: [0, 1] });
  for (const sourceRef of [
    "A:1",
    "hand-A-1-1",
    "discard-B-0--1",
    "board-A-1-60",
    "discard-C-1-1",
    "board-A-1-1-1",
    "discard-A-00-1",
    "attachment-A-0-0",
  ]) {
    expect(ActionSchema.safeParse({ ...base, sourceRef }).success).toBe(false);
  }
  for (const targets of [[], [-1], [1.5], [60], ["1"], Array(61).fill(0)])
    expect(ActionSchema.safeParse({ ...base, targets }).success).toBe(false);
  expect(ActionSchema.safeParse({ ...base, seat: "B" }).success).toBe(false);
  expect(ActionSchema.safeParse({ kind: "recover_discard", index: 1 }).success).toBe(false);
});
