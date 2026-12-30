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
    activeFactsSha256: "922487b300aaf6b9c9005b5e1b2f982fd0843916314bf56ea59a192ee227fa9e",
    reviewSha256: "6a4dad0d0030d06b7ec49c57ed49e4ac3e0139e9a15f7136b6cad4af9b8cad73",
  });
  expect(run("scope", "step3")).toMatchObject({
    products: ["CS1.5C", "CS1DC", "CSVE1C2"],
    evidence: { revision: "3" },
  });
  expect(run("registry", "step3").prints).toHaveLength(67);
  expect(run("verify", "step1")).toMatchObject({ registered: 166 });
  expect(run("verify", "step2")).toMatchObject({ registered: 81 });
}, 30000);
