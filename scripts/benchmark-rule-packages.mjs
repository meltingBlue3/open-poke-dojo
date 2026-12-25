#!/usr/bin/env node
// pnpm build; node scripts/benchmark-rule-packages.mjs [--directory DIR]
// [--adapter ./local-adapter.mjs] [--legacy-only] [--samples 3] [--tiers real,500,2000,9378]
// [--operations fixture,oracle,build-legacy,diagnose,read-legacy,verify-legacy,build-shards,read-shard,read-wide-shard,verify-shards,prepare,open,verify-indexed]
// A supplied directory retains only benchmark data and your own reports. Without
// it, a fresh OS temp directory is used. Use the same directory to compare variants.
// An adapter exports prepare({legacyPath,directory,tier,sha256}) and open(same);
// sha256 is the embedded canonical v2 logical digest, not a hash of its envelope.
// open returns {provider:{presets,resolveProfile(format,printIds)}, metrics?,close?}.
// Each resolveProfile returns {content,rules} for the complete two-deck union.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir, cpus, totalmem, release, availableParallelism } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { tiers } from "./rule-package-bench/fixture.mjs";

const { values } = parseArgs({
  options: {
    directory: { type: "string" },
    adapter: { type: "string" },
    "legacy-only": { type: "boolean", default: false },
    tiers: { type: "string" },
    samples: { type: "string", default: "1" },
    operations: { type: "string" },
    report: { type: "string" },
  },
});
const directory = values.directory
  ? resolve(values.directory)
  : mkdtempSync(join(tmpdir(), "opd-rule-bench-"));
mkdirSync(directory, { recursive: true });
const requested = values.tiers?.split(",") ?? tiers;
const adapter = values["legacy-only"]
  ? undefined
  : (values.adapter ?? fileURLToPath(new URL("./rule-package-bench/indexed.mjs", import.meta.url)));
const operations = [
  "fixture",
  "oracle",
  "build-legacy",
  "diagnose",
  "read-legacy",
  "verify-legacy",
  "build-shards",
  "read-shard",
  "read-wide-shard",
  "verify-shards",
  ...(adapter ? ["prepare", "open", "verify-indexed"] : []),
];
const selected = values.operations?.split(",") ?? operations;
const samples = Number(values.samples);
assert(
  requested.length &&
    new Set(requested).size === requested.length &&
    requested.every((t) => tiers.includes(t)),
);
assert(
  selected.length &&
    new Set(selected).size === selected.length &&
    selected.every((o) => operations.includes(o)),
);
assert(Number.isSafeInteger(samples) && samples >= 1 && samples <= 15);
const worker = fileURLToPath(new URL("./rule-package-bench/worker.mjs", import.meta.url));
const reportPath = values.report ? resolve(values.report) : join(directory, "report.json");
const report = {
  runtime: process.version,
  os: process.platform,
  kernel: release(),
  architecture: process.arch,
  logicalCpuAvailable: availableParallelism(),
  systemMemoryMiB: Math.round(totalmem() / 1048576),
  cpu: cpus()[0]?.model,
  samples,
  directory,
  heapLimitsMiB: { build: 1536, read: 192 },
  rows: [],
};
const comparable = (battle) => {
  const {
    frozenSha256,
    inputsSha256,
    eventsSha256,
    replay,
    turns,
    commits,
    result,
    selectedDefinitions,
    selectedPrints,
  } = battle;
  return {
    frozenSha256,
    inputsSha256,
    eventsSha256,
    replay,
    turns,
    commits,
    result,
    selectedDefinitions,
    selectedPrints,
  };
};
let reference;
const fatal = [];
function child(operation, tier) {
  const offline = ["fixture", "oracle", "build-legacy", "build-shards", "prepare"].includes(
    operation,
  );
  const controls = ["--expose-gc", "--max-old-space-size=" + (offline ? 1536 : 192)];
  const progressPath = join(
    directory,
    tier + "-" + operation + "-" + randomUUID() + ".progress.json",
  );
  const p = spawn(
    process.execPath,
    [...controls, worker, operation, tier, directory, ...(adapter ? [resolve(adapter)] : [])],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_OPTIONS: "", OPD_BENCH_PROGRESS: progressPath },
    },
  );
  // On Linux an aborting/OOM process cannot print final self-reported maxRSS.
  // VmHWM sampling of the child is a LOWER BOUND in that case; never invent a peak.
  let sampledKiB = 0,
    stdout = "",
    stderr = "",
    timedOut = false;
  const sample = () => {
    if (process.platform !== "linux" || !p.pid) return;
    try {
      sampledKiB = Math.max(
        sampledKiB,
        Number(
          /^VmHWM:\s+(\d+)/m.exec(readFileSync("/proc/" + p.pid + "/status", "utf8"))?.[1] ?? 0,
        ),
      );
    } catch {
      /* process exited */
    }
  };
  const poll = setInterval(sample, 50);
  const deadline = setTimeout(
    () => {
      timedOut = true;
      p.kill("SIGKILL");
    },
    offline || operation.startsWith("verify-") ? 900_000 : 180_000,
  );
  p.stdout.on("data", (chunk) => {
    stdout = (stdout + chunk).slice(-1_000_000);
  });
  p.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-8192);
  });
  const start = performance.now();
  return new Promise((resolveChild, reject) => {
    p.on("error", (error) => {
      clearInterval(poll);
      clearTimeout(deadline);
      reject(error);
    });
    p.on("close", (code, signal) => {
      clearInterval(poll);
      clearTimeout(deadline);
      let result;
      try {
        result = JSON.parse(stdout.trim().split("\n").at(-1));
      } catch {
        /* fatal/timeout before output */
      }
      if (!result || (code !== 0 && result.status === "ok"))
        result = {
          status: timedOut
            ? "timeout"
            : /heap out of memory|allocation failed|heap limit/i.test(stderr)
              ? "heap-out-of-memory"
              : "process-error",
          code,
          signal,
          stderrTail: stderr.slice(-2000),
        };
      if (result.status !== "ok" && existsSync(progressPath)) {
        try {
          result.partialVerification = JSON.parse(readFileSync(progressPath, "utf8"));
        } catch {
          // A fatal exit during a write may leave a truncated checkpoint.
        }
      }
      resolveChild({
        operation,
        tier,
        ...result,
        wallMs: Math.round(performance.now() - start),
        ...(sampledKiB && !result.endMemory
          ? { sampledPeakRssLowerBoundMiB: Math.round(sampledKiB / 1024) }
          : {}),
      });
    });
  });
}
for (const tier of requested) {
  for (const op of selected) {
    const reps = ["read-legacy", "read-shard", "read-wide-shard", "open"].includes(op)
      ? samples
      : 1;
    for (let repeat = 0; repeat < reps; repeat++) {
      const row = await child(op, tier);
      if (row.battle) {
        const test = comparable(row.battle);
        if (!reference) reference = test;
        try {
          assert.deepEqual(test, reference);
        } catch {
          fatal.push(op + "/" + tier + " frozen material or replay evidence changed");
        }
      }
      if (row.status !== "ok") {
        // Actual v2 capacity outcomes are data, not reasons to skip other variants.
        const capacity =
          [
            "build-legacy",
            "diagnose",
            "read-legacy",
            "verify-legacy",
            "verify-shards",
            "build-shards",
            "read-shard",
            "read-wide-shard",
          ].includes(op) &&
          (row.error === "RESOURCE_LIMIT" || row.status === "heap-out-of-memory");
        if (!capacity) fatal.push(op + "/" + tier + ": " + (row.error ?? row.status));
      }
      report.rows.push({ repeat: repeat + 1, ...row });
      report.equivalence = { reference, fatal };
      writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
      console.log(
        op +
          "/" +
          tier +
          ": " +
          row.status +
          (row.error ? " (" + row.error + ")" : "") +
          (row.readyMs !== undefined
            ? " ready=" + row.readyMs + "ms, retained=" + row.readyMemory.heapMiB + "MiB"
            : ""),
      );
    }
  }
}
if (!existsSync(reportPath)) throw Error("No benchmark results");
console.log(reportPath);
if (fatal.length) {
  console.error(fatal.join("\n"));
  process.exitCode = 1;
}
