import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { recipeCoverage } from "../src/recipe-coverage.js";
import { confirm, confirmRows } from "./confirmed-fixture.js";
import { accepted, unsafe, rawRow } from "./recipe-effects-fixture.js";

const cli = resolve(import.meta.dirname, "../dist/recipe-coverage-cli.js");
const matrix = resolve(
  import.meta.dirname,
  "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
);
const build = resolve(import.meta.dirname, "../../../scripts/build-recipe-coverage-bundle.mjs");
let dir: string, store: string, opts: string[];

function run(args: string[], entry = cli, cwd?: string) {
  return spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    ...(cwd ? { cwd } : {}),
  });
}

function treeDigest(path: string): string {
  const hash = createHash("sha256");
  for (const file of readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => join(item.parentPath, item.name))
    .sort()) {
    hash.update(file).update(readFileSync(file));
  }
  return hash.digest("hex");
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "recipe-coverage-"));
  // The normal fixture round-trip is fabricated input, never publication authority.
  const pin = confirm(dir);
  store = dir;
  opts = [
    "--store",
    store,
    "--confirmed-batch",
    pin.batchId,
    "--manifest-sha256",
    pin.manifestSha256,
    "--matrix",
    matrix,
  ];
}, 60_000);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test("all confirmed prints and raw slots partition once; bounded chunks agree with one review", () => {
  const source = readConfirmedSource(store, opts[3]!, opts[5]!);
  const report = recipeCoverage(source, matrix);
  expect(recipeCoverage(source, matrix, 1)).toEqual(report);
  expect(recipeCoverage(source, matrix, 2)).toEqual(report);
  expect(() => recipeCoverage(source, matrix, 129)).toThrow();
  expect(report).toMatchObject({
    kind: "confirmed_recipe_coverage",
    reviewOnly: true,
    admission: "not_evaluated",
    total: { prints: 4, rawSlotReferences: 4 },
    sourceReady: { prints: 3, rawSlotReferences: 3 },
    sourceRestricted: { prints: 1, rawSlotReferences: 1 },
    candidates: { prints: 2, rawSlotReferences: 2 },
    needsReview: { prints: 2, rawSlotReferences: 2 },
    distinctCandidateFamilies: 2,
    distinctCandidateTemplates: 0,
    byFamily: {
      basic_energy: { prints: 1, rawSlotReferences: 1 },
      textless_fixed_damage: { prints: 1, rawSlotReferences: 1 },
    },
    reviewReasonPrintCounts: {
      missing_retreat_cost: 1,
      source_not_ready: 1,
      unsupported_category: 1,
    },
  });
  const before = treeDigest(store);
  const result = run(opts);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual(report);
  expect(run(opts).stdout).toBe(result.stdout);
  expect(treeDigest(store)).toBe(before);
  for (const field of [
    "printId",
    "slotKey",
    "rawName",
    "rawText",
    "cardName",
    "path",
    "reviewedBy",
    "fieldPaths",
    "sourceRevision",
    "伊布",
    "高级球",
    "啃咬",
    "playable",
    "gameplayId",
  ])
    expect(result.stdout).not.toContain(field);
}, 60_000);

test("matrix projection leads are explicit and never presented as candidates", () => {
  const result = run(["--matrix", matrix, "--matrix-only"]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    kind: "recipe_matrix_lead_diagnostic",
    indexedPrints: 21696,
    indexedSlotReferences: 34689,
    printsWithDirectLead: 1452,
    printsWithOnlyLeadOrTextlessSlotsAndNoSignals: 590,
    templates: [
      { template: "L07", distinctDirectRows: 293, printReferences: 917, slotReferences: 920 },
      { template: "L14", distinctDirectRows: 76, printReferences: 367, slotReferences: 367 },
      { template: "L21", distinctDirectRows: 64, printReferences: 177, slotReferences: 183 },
    ],
  });
  expect(result.stdout).not.toContain("candidates");
  expect(result.stdout).not.toContain("confirmedBatchId");
});

test("frozen raw SQLite is read-only diagnostic preflight, never a confirmation or candidate estimate", () => {
  const before = treeDigest(store);
  const out = run(["--matrix", matrix, "--raw-sqlite", join(store, "source.sqlite3")]);
  expect(out.status, out.stderr).toBe(0);
  expect(JSON.parse(out.stdout)).toMatchObject({
    kind: "unconfirmed_recipe_source_diagnostic",
    scopeClaimed: false,
    correctionsApplied: false,
    rawPrintCount: 4,
    rawSlotReferences: 4,
    uncorrectedSourceReadyPrints: 3,
    uncorrectedSourceRestrictedPrints: 1,
  });
  expect(out.stdout).not.toContain("candidates");
  expect(out.stdout).not.toContain("confirmedBatchId");
  expect(treeDigest(store)).toBe(before);
});

test("failures never serialize source details or private paths; no partial report", () => {
  const invalidMatrix = join(dir, "PRIVATE_SENTINEL-invalid.json");
  writeFileSync(invalidMatrix, '{"rawName":"PRIVATE_SENTINEL"}');
  const invalidPath = join(dir, "PRIVATE_SENTINEL-nonexistent.sqlite");
  for (const args of [
    ["--matrix", invalidMatrix, "--matrix-only"],
    ["--matrix", matrix, "--raw-sqlite", invalidPath],
    [...opts.slice(0, 5), "0".repeat(64), ...opts.slice(6)],
    [...opts, "--matrix-only"],
    [...opts, "--matrix", matrix],
    [...opts, "--draft-dir", invalidPath],
    ["--store", invalidPath, ...opts.slice(2)],
    ["--matrix", matrix, "--raw-sqlite", invalidPath, "--store", invalidPath],
    [...opts.slice(0, -1), invalidMatrix],
  ]) {
    const out = run(args);
    expect(out.status, args.join(" ")).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr).not.toContain("PRIVATE_SENTINEL");
  }
}, 60_000);

test("portable bundle runs detached from checkout with no external modules or private data", () => {
  const outside = join(dir, "portable");
  const result = run(["--out-dir", outside], build, dir);
  expect(result.status, result.stderr).toBe(0);
  expect(readdirSync(outside).sort()).toEqual(["card-recipes-coverage.mjs"]);
  const portable = join(outside, "card-recipes-coverage.mjs");
  const portableMatrix = join(outside, "09-rule-coverage.json");
  copyFileSync(matrix, portableMatrix);
  const args = [...opts.slice(0, -1), portableMatrix];
  const fromCheckout = run(opts);
  const bundled = run(args, portable, outside);
  expect(bundled.status, bundled.stderr).toBe(0);
  expect(bundled.stdout).toBe(fromCheckout.stdout);
  expect(run(["--matrix", portableMatrix, "--matrix-only"], portable, outside).stdout).toBe(
    run(["--matrix", matrix, "--matrix-only"]).stdout,
  );
  // Copying a modified matrix is not sufficient to pass the canonical verification.
  writeFileSync(portableMatrix, "{}");
  const rejected = run(args, portable, outside);
  expect(rejected.status).toBe(1);
  expect(rejected.stdout).toBe("");
}, 60_000);

test("complete synthetic effect prints count templates once per print and all matching slots only on accepted cards", () => {
  const other = mkdtempSync(join(tmpdir(), "recipe-coverage-effects-"));
  try {
    const pin = confirmRows(other, [...accepted, ...unsafe].map(rawRow));
    const source = readConfirmedSource(other, pin.batchId, pin.manifestSha256);
    const report = recipeCoverage(source, matrix, 3);
    expect(recipeCoverage(source, matrix)).toEqual(report);
    expect(report).toMatchObject({
      total: { prints: 15, rawSlotReferences: 22 },
      candidates: { prints: 10, rawSlotReferences: 13 },
      needsReview: { prints: 5, rawSlotReferences: 9 },
      distinctCandidateFamilies: 1,
      distinctCandidateTemplates: 3,
      byFamily: { simple_attack_effects: { prints: 10, rawSlotReferences: 13 } },
      byTemplate: {
        "L07@1": { prints: 5, attackSlotReferences: 6 },
        "L14@1": { prints: 2, attackSlotReferences: 2 },
        "L21@1": { prints: 3, attackSlotReferences: 3 },
      },
      reviewReasonPrintCounts: { unsupported_attack_template: 5 },
    });
    const out = run([
      "--store",
      other,
      "--confirmed-batch",
      pin.batchId,
      "--manifest-sha256",
      pin.manifestSha256,
      "--matrix",
      matrix,
    ]);
    expect(out.status, out.stderr).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual(report);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
}, 60_000);

test("repeated reasons count once per rejected print and never expose private dynamic keys", () => {
  const other = mkdtempSync(join(tmpdir(), "recipe-coverage-duplicate-reasons-"));
  try {
    const pin = confirm(other, (row) =>
      row.id !== 209
        ? row
        : {
            ...row,
            detail_json: JSON.stringify({
              ...JSON.parse(row.detail_json!),
              PRIVATE_SENTINEL_1: true,
              PRIVATE_SENTINEL_2: true,
            }),
          },
    );
    const source = readConfirmedSource(other, pin.batchId, pin.manifestSha256);
    const report = recipeCoverage(source, matrix);
    expect(report.reviewReasonPrintCounts).toMatchObject({
      source_not_ready: 2,
      unknown_source_key: 1,
    });
    expect(JSON.stringify(report)).not.toContain("PRIVATE_SENTINEL");
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
}, 60_000);
