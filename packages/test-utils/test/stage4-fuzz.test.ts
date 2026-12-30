import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import { test, expect } from "vitest";
import * as fc from "fast-check";

type Job = { worker: number; seed: number; a: number; b: number };
type Result = { total: number; seeds: number[] };

function runJob(workerData: Job) {
  return new Promise<Result>((resolve, reject) => {
    const worker = new Worker(new URL("./stage4-worker.ts", import.meta.url), { workerData });
    let result: Result | undefined;
    worker.once("error", reject);
    worker.once("message", (message: Result) => {
      result = message;
    });
    worker.once("exit", (code) => {
      if (code || !result) reject(Error("worker exit " + code + " for job " + workerData.worker));
      else resolve(result);
    });
  });
}

test("10000 legal transitions preserve invariants and all 120 instances", async () => {
  const jobs: Job[] = [];
  fc.assert(
    fc.property(
      fc.integer(),
      fc.integer({ min: 0, max: 3 }),
      fc.integer({ min: 0, max: 3 }),
      (seed, a, b) => {
        jobs.push({ worker: jobs.length, seed, a, b });
      },
    ),
    { seed: 4214, numRuns: 16 },
  );
  // The job index determines the seed range independently of completion order.
  const pending = jobs.values();
  const results: Result[] = [];
  const concurrency = Math.min(4, availableParallelism());
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (const job of pending) results.push(await runJob(job));
    }),
  );
  expect(new Set(results.flatMap((r) => r.seeds)).size).toBe(80);
  expect(results.reduce((a, b) => a + b.total, 0)).toBe(10000);
}, 180000);
