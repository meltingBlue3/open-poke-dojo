import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "vitest";

function run(mode: string, step: string) {
  const script = resolve(import.meta.dirname, "../review/historical-batch-input.mjs");
  return JSON.parse(execFileSync(process.execPath, [script, mode, step], { encoding: "utf8" }));
}

test("Step 3 retains all 67 prints, with a reproducible scope and the original review", () => {
  expect(run("verify", "step3")).toEqual({
    registered: 67,
    active: 67,
    activeFactsSha256: "8f7277459f0d5924f65e4b718e5fca1a5db6b8139f46f91f5669c16319787c4c",
    reviewSha256: "3b1b37cf59ae2eb9fb1ec860e78e18aedb07ac82f64dba11ad84edb024ea0530",
  });
  expect(run("scope", "step3")).toMatchObject({
    products: ["CS1.5C", "CS1DC", "CSVE1C2"],
    evidence: { revision: "3" },
  });
  expect(run("registry", "step3").prints).toHaveLength(67);
  expect(run("verify", "step1")).toMatchObject({ registered: 166 });
  expect(run("verify", "step2")).toMatchObject({ registered: 81 });
}, 30000);
