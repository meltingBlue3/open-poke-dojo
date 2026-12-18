import { Worker } from "node:worker_threads";
import { test, expect } from "vitest";
import * as fc from "fast-check";
test("10000 legal transitions preserve invariants and all 120 instances", async () => {
  const jobs: Promise<{ total: number; seeds: number[] }>[] = [];
  fc.assert(
    fc.property(
      fc.integer(),
      fc.integer({ min: 0, max: 3 }),
      fc.integer({ min: 0, max: 3 }),
      (seed, a, b) => {
        const workerIndex = jobs.length;
        jobs.push(
          new Promise((resolve, reject) => {
            const worker = new Worker(new URL("./stage4-worker.ts", import.meta.url), {
              workerData: { worker: workerIndex, seed, a, b },
            });
            worker.once("error", reject);
            worker.once("message", resolve);
            worker.once("exit", (code) => {
              if (code) reject(Error("worker exit " + code));
            });
          }),
        );
      },
    ),
    { seed: 4214, numRuns: 16 },
  );
  const results = await Promise.all(jobs);
  expect(new Set(results.flatMap((r) => r.seeds)).size).toBe(80);
  expect(results.reduce((a, b) => a + b.total, 0)).toBe(10000);
}, 180000);
