import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { canonicalBytes, parseCandidate, parseEvidence, parseRelease } from "@open-poke-dojo/cards";
import { freezeCandidate, sha256 } from "../src/index.js";

import { simulatedRelease } from "./release-fixture.js";

const files = freezeCandidate({
  authoring: readFileSync(new URL("../examples/authoring.json", import.meta.url)),
  source: {
    kind: "fixture",
    bytes: readFileSync(new URL("../examples/source.json", import.meta.url)),
  },
});
const parsed = parseCandidate(files, sha256);
const { candidateDigest } = parsed.header;
const { report, decision } = simulatedRelease(parsed);
test("CP17 the report must cover each frozen plan key, retain failures and reference the same candidate", () => {
  const parse = (v: unknown) => parseEvidence(files, canonicalBytes(v), sha256);
  expect(parse(report).evidenceDigest).toBe(decision.evidenceDigest);
  const [first, ...rest] = report.results;
  for (const invalid of [
    { ...report, candidateDigest: "d".repeat(64) },
    { ...report, results: rest },
    { ...report, results: [rest[0], ...rest] },
    { ...report, results: [{ ...first, expectedSha256: "e".repeat(64) }, ...rest] },
    {
      ...report,
      results: [{ ...first, assertions: { ...first!.assertions, visibility: "failed" } }, ...rest],
    },
    { ...report, approved: true },
  ])
    expect(() => parse(invalid)).toThrow();
  const failed = {
    ...first,
    status: "failed",
    firstDifference: "visibility",
    assertions: { ...first!.assertions, visibility: "failed" },
  };
  const second = { ...report, results: [failed, ...rest] };
  expect(parse(second).allPassed).toBe(false);
  expect(parse(second).evidenceDigest).not.toBe(decision.evidenceDigest);
  expect(parse(report).candidateDigest).toBe(candidateDigest);
});
test("a matching report and an authority string cannot promote a fixture", () => {
  const check = (d: unknown) =>
    parseRelease(files, canonicalBytes(report), canonicalBytes(d), sha256);
  expect(() => check(decision)).toThrow(/validation_only/);
  expect(() =>
    check({ ...decision, action: "reject", approvedScope: null, extra: true }),
  ).toThrow();
  expect(() =>
    check({ ...decision, action: "reject", approvedScope: null, evidenceDigest: "e".repeat(64) }),
  ).toThrow();
  const refusal = check({ ...decision, action: "reject", approvedScope: null });
  expect(refusal.authorization).toBe("not_checked");
  expect(refusal.decisionDigest).toMatch(/^[a-f0-9]{64}$/u);
});
