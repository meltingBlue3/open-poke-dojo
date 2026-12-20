import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { canonicalBytes, type Authoring, type SourcePrint } from "@open-poke-dojo/cards";
import { freezeCandidate, sha256 } from "../src/index.js";
import { writeCandidate } from "../src/files.js";
import { runContentCli as run } from "./process.js";

function sample() {
  const root = mkdtempSync(join(tmpdir(), "opd-compare-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  function build(
    dir: string,
    edit?: (spec: Authoring, source: { catalogNamespace: string; prints: SourcePrint[] }) => void,
  ) {
    const input = (name: string) =>
      JSON.parse(readFileSync(new URL("../examples/" + name + ".json", import.meta.url), "utf8"));
    const spec: Authoring = input("authoring");
    const source: { catalogNamespace: string; prints: SourcePrint[] } = input("source");
    edit?.(spec, source);
    for (const e of spec.entries) {
      e.sourceRecordSha256 = sha256(
        canonicalBytes(source.prints.find((p) => p.printId === e.printId)),
      );
    }
    const files = freezeCandidate({
      authoring: canonicalBytes(spec),
      source: { kind: "fixture", bytes: canonicalBytes(source) },
    });
    return writeCandidate(join(root, dir), files).header.candidateDigest;
  }
  const from = build("first");
  const compare = (to: string, out: string, ...extra: string[]) =>
    run(
      root,
      "compare",
      "--from-dir",
      "first",
      "--from-digest",
      from,
      "--to-dir",
      "second",
      "--to-digest",
      to,
      "--out",
      out,
      ...extra,
    );
  return { root, from, build, compare };
}

test("CP13/14 comparison pins both inputs and separates a new revision from a changed execution", async () => {
  const { root, from, build, compare } = sample();
  const to = build("second", ({ identity }) => {
    identity.predecessorDigest = from;
    identity.predecessorRevision = "1";
    identity.revision = "2";
  });
  const result = await compare(to, "report");
  expect(result.status, result.stderr).toBe(0);
  const file = join(root, "report", "comparison.json");
  const bytes = readFileSync(file);
  expect(JSON.parse(result.stdout)).toEqual({
    schemaVersion: 1,
    operation: "compare",
    reportSha256: sha256(bytes),
    authorization: "not_checked",
  });
  const report = JSON.parse(bytes.toString());
  expect(report).toMatchObject({
    schemaVersion: "comparison.v1",
    from: { candidateDigest: from, revision: "1" },
    to: { candidateDigest: to, revision: "2" },
    sameExecution: true,
    changes: [],
    differences: {
      identity: { from: { revision: "1" }, to: { revision: "2", predecessorDigest: from } },
    },
    history: "not_checked",
    review: { scope: "full_candidate" },
  });
  expect(bytes).toEqual(Buffer.from(canonicalBytes(report)));
  expect((await compare(to, "report")).status).not.toBe(0);
  expect(readFileSync(file)).toEqual(bytes);
  for (const [pin, out, ...extra] of [
    [from, "mismatch"],
    [to, "first/reports"],
    [to, "second/ledger/new"],
    [to, "duplicate", "--to-digest", to],
  ] as const) {
    const failure = await compare(pin, out, ...extra);
    expect(failure.status).toBe(1);
    expect(failure.stderr).not.toContain(root);
    expect(existsSync(join(root, out))).toBe(false);
  }
});

test("CP14 changed costs, wording and stable addresses trigger full review, including unchanged readers", async () => {
  const { root, build, compare } = sample();
  const to = build("second", (spec, source) => {
    spec.identity.revision = "2";
    const facts = source.prints[1]!.facts;
    if (facts.kind !== "basic_attack") throw Error("Expected attack");
    facts.cost.push(2);
    facts.attackName = "新招式";
    spec.entries[1]!.definitionRevision = "2";
    spec.entries[2]!.callSiteId = "native.search.changed";
    spec.entries[2]!.restrictionGroupId = "other.group";
    spec.plan.cases[0]!.expectedRef = "10#rechecked";
  });
  const result = await compare(to, "private");
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(readFileSync(join(root, "private", "comparison.json"), "utf8"));
  expect(report.sameExecution).toBe(false);
  expect(Object.keys(report.differences)).toEqual(["identity", "plan", "restrictions", "source"]);
  expect(report.differences.plan.to.cases[0].expectedRef).toBe("10#rechecked");
  expect(report.changes).toHaveLength(2);
  expect(report.changes[0]).toMatchObject({
    kind: "changed",
    printId: 209,
    fields: {
      wording: { to: { attack: "新招式" } },
      identity: { from: { definitionRevision: "1" }, to: { definitionRevision: "2" } },
      behavior: { from: { attacks: [{ cost: [11] }] }, to: { attacks: [{ cost: [11, 2] }] } },
    },
    from: { definitionRevision: "1", slotKey: "209:D:1" },
    to: { definitionRevision: "2" },
  });
  expect(report.changes[1]).toMatchObject({
    kind: "changed",
    printId: 881,
    fields: {
      positions: {
        from: { callSiteId: "native.search" },
        to: { callSiteId: "native.search.changed" },
      },
      restrictions: { to: { restrictionGroupId: "other.group" } },
    },
    to: { memberId: "T0297.2", callSiteId: "native.search.changed" },
  });
  expect(report.review).toMatchObject({
    scope: "full_candidate",
    prints: [1, 209, 881],
    branches: 7,
    checks: expect.arrayContaining(["pair_admission", "hidden_information", "bound_recovery"]),
  });
  expect(result.stdout).not.toMatch(/native|T0297|cost|新招式/);
});

test("CP10/49 numbers in another catalog represent distinct removed and added prints, even with identical text", async () => {
  const { root, build, compare } = sample();
  const to = build("second", (_, source) => {
    source.catalogNamespace = "fixture/other";
  });
  const result = await compare(to, "report");
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(readFileSync(join(root, "report", "comparison.json"), "utf8"));
  expect(report.changes).toEqual(
    [1, 209, 881].flatMap((printId) => [
      expect.objectContaining({ kind: "removed", printId, to: null }),
      expect.objectContaining({ kind: "added", printId, from: null }),
    ]),
  );
  expect(report.sameExecution).toBe(false);
});

test("matching candidates have no deltas, and damaged or incomplete inputs never produce a report", async () => {
  const { root, from, build, compare } = sample();
  expect(build("second")).toBe(from);
  const result = await compare(from, "identical");
  expect(result.status, result.stderr).toBe(0);
  const expected = readFileSync(join(root, "identical", "comparison.json"));
  expect(JSON.parse(expected.toString())).toMatchObject({
    sameExecution: true,
    differences: {},
    changes: [],
    review: { scope: "identical_candidate", checks: [] },
    history: "not_checked",
  });
  expect((await compare(from, "repeat")).status).toBe(0);
  expect(readFileSync(join(root, "repeat", "comparison.json"))).toEqual(expected);
  writeFileSync(join(root, "second", "execution", "content.json"), "{}");
  const damaged = await compare(from, "damaged");
  expect(damaged.status).toBe(1);
  expect(damaged.stdout).toBe("");
  expect(damaged.stderr).not.toContain(root);
  expect(existsSync(join(root, "damaged"))).toBe(false);
});
