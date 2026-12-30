import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { confirm } from "./confirmed-fixture.js";
import { projectBrowseIndex } from "../src/browse-project.js";
import { readConfirmedSource } from "@open-poke-dojo/card-import";

let fixture: string, output: string, batch: string, pin: string;
beforeAll(() => {
  fixture = mkdtempSync(join(tmpdir(), "opd-browse-source-"));
  output = mkdtempSync(join(tmpdir(), "opd-browse-test-"));
  ({ batchId: batch, manifestSha256: pin } = confirm(fixture));
});
afterAll(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  if (output) rmSync(output, { recursive: true, force: true });
});
function project(out: string, sha = pin) {
  return spawnSync(
    process.execPath,
    [
      resolve(import.meta.dirname, "../dist/browse-project-cli.js"),
      "--store",
      fixture,
      "--confirmed-batch",
      batch,
      "--manifest-sha256",
      sha,
      "--out",
      out,
    ],
    { encoding: "utf8" },
  );
}

test("renders only ordered public metadata; neither restricted prints nor adopted energy attributes are lost", () => {
  const source = readConfirmedSource(fixture, batch, pin);
  const original = readFileSync(join(fixture, "handoffs.sqlite3"));
  const file = join(output, "index.json"),
    result = project(file);
  expect(result.status, result.stderr).toBe(0);
  const bytes = readFileSync(file);
  const expected = projectBrowseIndex(source);
  expect(JSON.parse(bytes.toString())).toEqual(expected);
  expect(expected.prints.map((x) => x.printId)).toEqual(["cn:1", "cn:209", "cn:881", "cn:13927"]);
  for (const row of expected.prints)
    expect(Object.keys(row).sort()).toEqual([
      "attribute",
      "category",
      "collectorNumber",
      "mark",
      "name",
      "printId",
      "setCode",
    ]);
  expect(expected.prints[0]).toMatchObject({
    name: "基本草能量",
    category: "energy",
    attribute: 1,
  });
  expect(expected.prints[3]).toMatchObject({ name: "皮卡丘", category: "pokemon" });
  expect(source.readArchive(13927).dataAvailability).toBe("review_or_reject_only");
  expect(JSON.parse(result.stdout)).toMatchObject({
    prints: 4,
    playablePrintCount: null,
    sourceSnapshotId: source.receipt.sourceSnapshotId,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  expect(project(file).status).toBe(1);
  expect(readFileSync(file)).toEqual(bytes);
  expect(readFileSync(join(fixture, "handoffs.sqlite3"))).toEqual(original);
});

test("does not create output on bad pins, write into the source store, or silently drop/duplicate source IDs", () => {
  const file = join(output, "invalid.json");
  expect(project(file, "0".repeat(64)).status).toBe(1);
  expect(existsSync(file)).toBe(false);
  expect(project(join(fixture, "browse.json")).status).toBe(1);
  expect(existsSync(join(fixture, "browse.json"))).toBe(false);
  const source = readConfirmedSource(fixture, batch, pin);
  expect(() => projectBrowseIndex({ ...source, printIds: source.printIds.slice(1) })).toThrow(
    "Incomplete",
  );
  expect(() => projectBrowseIndex({ ...source, printIds: source.printIds.map(() => 1) })).toThrow(
    "Invalid",
  );
});

test("rejects labels the server cannot load without publishing the private value", () => {
  const source = readConfirmedSource(fixture, batch, pin);
  const name = "x".repeat(300);
  expect(() =>
    projectBrowseIndex({
      ...source,
      readArchive: (id) => ({
        ...source.readArchive(id),
        rawName: name,
      }),
    }),
  ).toThrow(/^Invalid public label for print 1$/);
});
