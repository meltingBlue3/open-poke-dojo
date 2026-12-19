import { z } from "zod";
import { canonicalBytes, digestContent, readContentJson, type Sha256 } from "./codec.js";
import {
  immutable,
  parseCandidate,
  sameBytes,
  type CandidateFiles,
  type ParsedCandidate,
} from "./candidate.js";
import { caseKey } from "./profile.js";
import { CaseKeySchema, ScopeSchema, id, instant, sha, text } from "./schema.js";

const state = z.enum(["not_run", "passed", "failed", "incomplete", "blocked"]);
const result = CaseKeySchema.extend({
  expectedSha256: sha,
  environment: id,
  inputSha256: sha.nullable(),
  actualSha256: sha.nullable(),
  status: state,
  firstDifference: text.nullable(),
  assertions: z.strictObject({ facts: state, state, permissions: state, visibility: state }),
}).superRefine((r, ctx) => {
  const verdicts = Object.values(r.assertions);
  const status = verdicts.every((s) => s === "passed")
    ? "passed"
    : verdicts.includes("failed")
      ? "failed"
      : verdicts.includes("blocked")
        ? "blocked"
        : verdicts.every((s) => s === "not_run")
          ? "not_run"
          : "incomplete";
  if (
    status !== r.status ||
    (status === "passed") !== (r.firstDifference === null) ||
    ((status === "passed" || status === "failed") && (!r.actualSha256 || !r.inputSha256)) ||
    (status === "not_run" && r.actualSha256 !== null)
  )
    ctx.addIssue({ code: "custom", message: "Inconsistent outcome or missing evidence" });
});
export const EvidenceSchema = z.strictObject({
  schemaVersion: z.literal("evidence.v1"),
  candidateDigest: sha,
  planDigest: sha,
  runId: id,
  verifierVersion: id,
  operator: text,
  recordedAt: instant,
  results: z.array(result).min(1),
});
export const DecisionSchema = z.strictObject({
  schemaVersion: z.literal("decision.v1"),
  candidateDigest: sha,
  evidenceDigest: sha,
  action: z.enum(["approve", "reject"]),
  approvedScope: ScopeSchema.nullable(),
  authority: text,
  decidedAt: instant,
  reason: text,
  predecessorDecision: sha.nullable(),
});

function correlate({ candidate, plan }: ParsedCandidate, bytes: Uint8Array, sha256: Sha256) {
  const report = EvidenceSchema.parse(readContentJson(bytes));
  if (
    report.candidateDigest !== candidate.candidateDigest ||
    report.planDigest !== candidate.body.build.planDigest ||
    report.results.length !== plan.cases.length
  )
    throw Error("Wrong candidate, plan or result count");
  for (const [i, obligation] of plan.cases.entries()) {
    const actual = report.results[i]!;
    if (
      caseKey(actual) !== caseKey(obligation) ||
      actual.expectedSha256 !== obligation.expectedSha256 ||
      actual.environment !== obligation.environment
    )
      throw Error("Missing or conflicting evidence: " + caseKey(obligation));
  }
  return immutable({
    report,
    candidateDigest: candidate.candidateDigest,
    evidenceDigest: digestContent("evidence", report, sha256),
    allPassed: report.results.every((r) => r.status === "passed"),
  });
}

export function parseEvidence(files: CandidateFiles, bytes: Uint8Array, sha256: Sha256) {
  return correlate(parseCandidate(files, sha256), bytes, sha256);
}

/** Verify document links, never grant publishing authority. The issuer and
 * referenced raw results must be checked by a trusted registry separately. */
export function parseRelease(
  files: CandidateFiles,
  evidence: Uint8Array,
  decisionBytes: Uint8Array,
  sha256: Sha256,
) {
  const parsed = parseCandidate(files, sha256);
  const result = correlate(parsed, evidence, sha256);
  const decision = DecisionSchema.parse(readContentJson(decisionBytes));
  if (
    decision.candidateDigest !== result.candidateDigest ||
    decision.evidenceDigest !== result.evidenceDigest ||
    decision.decidedAt < result.report.recordedAt
  )
    throw Error("Decision reference mismatch");
  if (decision.action === "approve") {
    if (parsed.header.purpose !== "formal") throw Error("Cannot approve validation_only");
    if (
      !result.allPassed ||
      !sameBytes(
        canonicalBytes(decision.approvedScope),
        canonicalBytes(parsed.candidate.body.scope),
      )
    )
      throw Error("Missing evidence or scope mismatch");
  } else if (decision.approvedScope !== null) throw Error("Rejection cannot grant a scope");
  return immutable({
    ...result,
    decision,
    decisionDigest: digestContent("decision", decision, sha256),
    authorization: "not_checked" as const,
  });
}
