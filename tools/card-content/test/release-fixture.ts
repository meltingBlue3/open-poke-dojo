import { digestContent, type ParsedCandidate } from "@open-poke-dojo/cards";
import { sha256 } from "../src/index.js";

// Deliberately synthetic documents for link and scope checks only.
export function simulatedRelease({ candidate, plan }: ParsedCandidate) {
  const { candidateDigest, body } = candidate;
  const report = {
    schemaVersion: "evidence.v1",
    candidateDigest,
    planDigest: body.build.planDigest,
    runId: "simulation",
    verifierVersion: "test.v1",
    operator: "test-only",
    recordedAt: "2026-12-18T00:00:00.000Z",
    results: plan.cases.map(
      ({ caseId, branch, scope, expectedRevision, expectedSha256, environment }) => ({
        caseId,
        branch,
        scope,
        expectedRevision,
        expectedSha256,
        environment,
        inputSha256: "b".repeat(64),
        actualSha256: "c".repeat(64),
        status: "passed",
        firstDifference: null,
        assertions: {
          facts: "passed",
          permissions: "passed",
          state: "passed",
          visibility: "passed",
        },
      }),
    ),
  };
  const decision = {
    schemaVersion: "decision.v1",
    candidateDigest,
    evidenceDigest: digestContent("evidence", report, sha256),
    action: "approve",
    approvedScope: body.scope,
    authority: "test-only",
    decidedAt: "2026-12-18T01:00:00.000Z",
    reason: "test",
    predecessorDecision: null,
  };
  return { report, decision };
}
