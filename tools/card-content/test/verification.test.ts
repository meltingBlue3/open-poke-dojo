import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  type Authoring,
  type SourcePrint,
  canonicalBytes,
  parseCandidate,
  parseEvidence,
  readContentJson,
} from "@open-poke-dojo/cards";
import { verifyCandidate, recheckEvidence } from "@open-poke-dojo/rule-audit";
import { freezeCandidate, sha256 } from "../src/index.js";

const example = (file: string) =>
  readFileSync(new URL("../examples/" + file + ".json", import.meta.url));
function fixture(edit?: (spec: Authoring, data: { prints: SourcePrint[] }) => void) {
  const spec = JSON.parse(example("authoring").toString()),
    data = JSON.parse(example("source").toString());
  edit?.(spec, data);
  const files = freezeCandidate({
    authoring: canonicalBytes(spec),
    source: { kind: "fixture", bytes: canonicalBytes(data) },
  });
  const { header, plan } = parseCandidate(files, sha256);
  const run = {
    candidateDigest: header.candidateDigest,
    runId: "review-01",
    operator: "offline-test",
    recordedAt: "2026-12-18T01:00:00.000Z",
  };
  return { files, run, plan };
}
test("CP17 a relinked expectation cannot mark a dropped obligation as verified", () => {
  const { files, run, plan } = fixture((spec) => {
    spec.plan.cases[0]!.expectedSha256 = "0".repeat(64);
  });
  expect(() => verifyCandidate(files, { ...run, candidateDigest: "f".repeat(64) })).toThrow(
    /candidate/i,
  );
  const result = verifyCandidate(files, run);
  const evidence = parseEvidence(files, result.evidence, sha256);
  expect(evidence.report.results.length).toBe(plan.cases.length);
  expect(evidence.allPassed).toBe(false);
  expect(evidence.report.results[0]).toMatchObject({
    status: "blocked",
    firstDifference: "expectation:CP19/insufficient",
    inputSha256: null,
    actualSha256: null,
  });
  expect(result.authorization).toBe("not_checked");
  expect(result.coverage).toMatchObject({
    prints: 3,
    names: 3,
    requiredSlots: 3,
    verifiedSlots: 2,
    applicableBranches: 7,
    passedBranches: 6,
    unresolved: [{ caseId: "CP19", branch: "insufficient", status: "blocked" }],
  });
}, 60000);
test("CP17/19–24/31 run every obligation with replayable inputs and independently checked observations", () => {
  const { files, run, plan } = fixture();
  const result = verifyCandidate(files, run);
  const evidence = parseEvidence(files, result.evidence, sha256);
  expect(evidence.report.results.map((r) => r.firstDifference)).toEqual(plan.cases.map(() => null));
  expect(evidence.allPassed).toBe(true);
  expect(evidence.evidenceDigest).toBe(result.evidenceDigest);
  expect(result.attachments.size).toBe(14);
  expect(result.coverage).toMatchObject({
    prints: 3,
    names: 3,
    requiredSlots: 3,
    verifiedSlots: 3,
    applicableBranches: 7,
    passedBranches: 7,
    restrictedRelations: 0,
    verifiedRestrictions: 0,
    legacySamples: 0,
    legacyStatus: "not_run",
    unresolved: [],
  });
  for (const r of evidence.report.results) {
    const input = result.attachments.get(r.inputSha256!)!,
      actual = result.attachments.get(r.actualSha256!)!;
    expect(sha256(input)).toBe(r.inputSha256);
    expect(sha256(actual)).toBe(r.actualSha256);
    expect(readContentJson(input)).toMatchObject({
      branch: r.branch,
      candidateDigest: run.candidateDigest,
    });
    const observation = readContentJson(actual);
    expect(observation).toMatchObject({
      branch: r.branch,
      observations: {
        facts: expect.any(Object),
        state: expect.any(Object),
        permissions: expect.any(Object),
        visibility: expect.any(Object),
      },
    });
    if (r.caseId === "CP19")
      expect(observation).toMatchObject({
        observations: { facts: { newChecks: 0, newRandom: 0, newPayments: 0 } },
      });
    if (r.caseId === "CP22") {
      const { trials } = observation as {
        trials: {
          checkpoints: { label: string; views: { prompt: null | { options: string[] } }[] }[];
        }[];
      };
      expect(trials).toHaveLength(2);
      for (const t of trials) {
        expect(t.checkpoints.map((x) => x.label)).toEqual([
          "ready",
          "cost",
          "paid",
          "restored",
          "settled",
        ]);
        expect(t.checkpoints[2]!.views).toEqual(t.checkpoints[3]!.views);
        expect(t.checkpoints.every((p) => p.views.length === 4)).toBe(true);
      }
      expect(trials.map((t) => t.checkpoints[2]!.views[0]!.prompt!.options.length)).toEqual([1, 0]);
      const external = trials.map((t) => t.checkpoints.map((p) => p.views.slice(1)));
      expect(external[0]).toEqual(external[1]);
    }
    if (r.caseId === "CP24") {
      expect(observation).toMatchObject({
        observations: { state: { winner: "B", minimalPrints: [1, 209], equalSteps: 13 } },
      });
      const { trials } = observation as {
        trials: {
          comparisons: { minimalSha256: string; fullSha256: string; commitVersion: number }[];
        }[];
      };
      const records = trials[0]!.comparisons;
      expect(records).toHaveLength(13);
      expect(new Set(records.map((x) => x.commitVersion)).size).toEqual(13);
      for (const row of records) {
        expect(row.minimalSha256).toMatch(/^[a-f0-9]{64}$/u);
        expect(row.fullSha256).toEqual(row.minimalSha256);
      }
    }
  }
}, 60000);

test("CP07/17 independently bind semantics even when the author recomputes every changed source digest", () => {
  const { files, run } = fixture((spec, data) => {
    const mon = data.prints.find((p) => p.printId === 209)!;
    if (mon.facts.kind !== "basic_attack") throw Error();
    mon.facts.hp = 70;
    spec.entries.find((e) => e.printId === 209)!.sourceRecordSha256 = sha256(canonicalBytes(mon));
  });
  const result = verifyCandidate(files, run);
  expect(result.allPassed).toBe(false);
  expect(
    result.report.results.every(
      (r) => r.firstDifference === "profile:starter" && r.status === "blocked",
    ),
  ).toBe(true);
  expect(result.attachments.size).toBe(0);
});
test("CP17 a linked all-green forgery fails independent re-execution; missing, extra and altered attachments fail earlier", () => {
  const { files, run } = fixture((spec) => {
    spec.plan.cases.forEach((row) => {
      row.environment = "unregistered";
    });
  });
  const result = verifyCandidate(files, run);
  expect(result.allPassed).toBe(false);
  const body = canonicalBytes({ untrusted: true });
  const key = sha256(body);
  const forged = canonicalBytes({
    ...result.report,
    results: result.report.results.map((row) => ({
      ...row,
      status: "passed",
      firstDifference: null,
      inputSha256: key,
      actualSha256: key,
      assertions: { state: "passed", permissions: "passed", visibility: "passed", facts: "passed" },
    })),
  });
  const parsed = parseEvidence(files, forged, sha256);
  expect(parsed.allPassed).toBe(true);
  const check = (attachments: Map<string, Uint8Array>) =>
    recheckEvidence(files, { evidence: forged, attachments }, parsed);
  expect(() => check(new Map())).toThrow(/Missing/);
  expect(() => check(new Map([[key, canonicalBytes(false)]]))).toThrow(/altered/);
  expect(() =>
    check(
      new Map([
        [key, body],
        ["f".repeat(64), body],
      ]),
    ),
  ).toThrow(/Unexpected attachment/);
  expect(() => check(new Map([[key, body]]))).toThrow(/Independent evidence mismatch/);
  expect(() =>
    recheckEvidence(files, result, { ...parsed, evidenceDigest: "e".repeat(64) }),
  ).toThrow(/pin/);
});

test("CP17 relinking the effective interval cannot extend the independently reviewed scope", () => {
  const { files, run } = fixture((spec) => {
    spec.scope.effectiveFrom = "2020-01-01T00:00:00.000Z";
  });
  const result = verifyCandidate(files, run);
  expect(result.allPassed).toBe(false);
  expect(result.report.results.every((r) => r.firstDifference === "scope:starter")).toBe(true);
});
