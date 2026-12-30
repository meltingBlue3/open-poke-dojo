import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { summarizeSource } from "../src/inventory.js";
import { confirm } from "./confirmed-fixture.js";

const cli = resolve(import.meta.dirname, "../dist/inventory-cli.js");
let dir: string, batchId: string, manifestSha256: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "opd-inventory-"));
  ({ batchId, manifestSha256 } = confirm(dir));
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});
const run = (command: string, ...args: string[]) =>
  spawnSync(
    process.execPath,
    [
      cli,
      command,
      "--store",
      dir,
      "--confirmed-batch",
      batchId,
      "--manifest-sha256",
      manifestSha256,
      ...args,
    ],
    { encoding: "utf8" },
  );
function output(command: string, ...args: string[]) {
  const result = run(command, ...args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}

test("reports source-only facts for the entire pinned fixture; selected rows do not change the denominator", () => {
  const db = join(dir, "handoffs.sqlite3");
  const before = readFileSync(db);
  const [header, ...all] = output("prints", "--all");
  expect(output("summary")).toEqual([header]);
  expect(header).toMatchObject({
    kind: "source_inventory",
    schemaVersion: 1,
    pin: { confirmedBatchId: batchId, manifestSha256, region: "CN" },
    currentSnapshot: {
      prints: 4,
      distinctRawNames: 4,
      rawSlotReferences: 4,
      slotsByKind: { B: 1, D: 2, T: 1 },
    },
    diagnostics: { missingRetreatPrints: 1 },
    withdrawnFromPredecessor: 0,
    review: {
      eligibility: "unknown",
      implementationReview: "not_reviewed",
      legalPrintCount: null,
      playablePrintCount: null,
    },
  });
  expect(header.currentSnapshot.readyForAuthoring + header.currentSnapshot.reviewOrRejectOnly).toBe(
    4,
  );
  expect(header.diagnostics.openIssueGroups).toBeGreaterThan(0);
  expect(
    Object.values<number>(header.diagnostics.openIssueGroupsByCode).reduce((a, b) => a + b, 0),
  ).toEqual(header.diagnostics.openIssueGroups);
  expect(all.map((row) => row.printId)).toEqual(["cn:1", "cn:209", "cn:881", "cn:13927"]);
  for (const row of all) {
    expect(row).toMatchObject({
      kind: "print",
      eligibility: "unknown",
      implementationReview: "not_reviewed",
    });
    for (const key of [
      "text",
      "raw",
      "fields",
      "reviewer",
      "displayMetadata",
      "imageUrl",
      "localImagePath",
      "slots",
      "detail_json",
    ])
      expect(row).not.toHaveProperty(key);
  }
  expect(all[1]).toMatchObject({
    sourceName: "伊布",
    regulationMarkText: "B",
    collectionNumber: null,
    sourceAvailability: "ready_for_authoring",
  });
  expect(all[3]).toMatchObject({
    sourceAvailability: "review_or_reject_only",
    sourceBlockers: expect.arrayContaining(["missing_retreat_cost@detail.retreatCost"]),
  });
  expect(output("prints", "--ids", "cn:13927,cn:209")).toEqual([header, all[1], all[3]]);
  expect(readFileSync(db)).toEqual(before);
});

test("archives are immutable and a rollback reports withdrawals from its confirmation, not old materials", () => {
  const source = readConfirmedSource(dir, batchId, manifestSha256);
  const archive = source.readArchive(209);
  expect(archive).toBe(source.readPrint(209).archive);
  expect(Object.isFrozen(archive.baseFacts)).toBe(true);
  expect(() => source.readArchive(999999)).toThrow("Unknown source print");

  // The importer verifies real rollback evidence. Here isolate the reporting contract
  // using its verified fixture material and a deliberately different receipt delta.
  const result = summarizeSource({
    ...source,
    receipt: {
      ...source.receipt,
      kind: "rollback",
      changes: { ...source.receipt.changes, withdrawnPrintIds: [9001] },
    },
  });
  expect(result.withdrawnFromPredecessor).toBe(1);
  expect(result.currentSnapshot.prints).toBe(4);
});

test("refuses an unpinned or ambiguous inventory or unknown print without emitting partial output", () => {
  for (const [cmd, args] of [
    ["summary", ["--all"]],
    ["prints", []],
    ["prints", ["--all", "--ids", "cn:1"]],
    ["prints", ["--ids", "cn:1,cn:999999"]],
    ["prints", ["--ids", "cn:1,cn:1"]],
    ["prints", ["--ids", "cn:1,cn:0"]],
    ["prints", ["--ids", "cn:1,cn:01"]],
    ["prints", ["--ids", "cn:1,cn:9007199254740992"]],
    ["prints", ["--all", "--all"]],
    ["summary", ["--typo"]],
  ] as const) {
    const result = run(cmd, ...args);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
  }
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "summary",
      "--store",
      dir,
      "--confirmed-batch",
      batchId,
      "--manifest-sha256",
      "0".repeat(64),
    ],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
});
