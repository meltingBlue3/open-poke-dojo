import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "vitest";

function run(mode: string, step: string) {
  const script = resolve(import.meta.dirname, "../review/historical-batch-input.mjs");
  return JSON.parse(execFileSync(process.execPath, [script, mode, step], { encoding: "utf8" }));
}

test("Step 3 retains all 67 prints, with the original scope and canonical-ID signed facts", () => {
  expect(run("verify", "step3")).toEqual({
    registered: 67,
    active: 67,
    activeFactsSha256: "4904961890dd0b6fa2d1b3479ef221ef8c9f48c9ca59b41eb3f406a735ad25c2",
    reviewSha256: "ae877d2f00353955a364490ada56c10f74a9b769ab83c66413d8be6d908f94f0",
  });
  expect(run("scope", "step3")).toMatchObject({
    products: ["CS1.5C", "CS1DC", "CSVE1C2"],
    evidence: { revision: "3" },
  });
  expect(run("registry", "step3").prints).toHaveLength(67);
  expect(run("verify", "step1")).toMatchObject({ registered: 166 });
  expect(run("verify", "step2")).toMatchObject({ registered: 81 });
}, 30000);
