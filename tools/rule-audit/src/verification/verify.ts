import { difference } from "./difference.js";
import {
  canonicalBytes,
  parseCandidate,
  parseEvidence,
  type EvidenceSchema,
  type CandidateFiles,
  type ParsedCandidate,
  type Plan,
} from "@open-poke-dojo/cards";
import { blocker, catalog, resolveCase, sha, type ConfirmedSource } from "./profile.js";
import { expected } from "./expectations.js";
import { observe } from "./observe.js";
import { Trial, TrialFailure, type TrialOptions, type StartTrial } from "./trial.js";

export interface VerificationRun {
  candidateDigest: string;
  runId: string;
  operator: string;
  recordedAt: string;
}
export interface EvidenceFiles {
  evidence: Uint8Array;
  attachments: ReadonlyMap<string, Uint8Array>;
}
export interface EvidencePin {
  candidateDigest: string;
  evidenceDigest: string;
}
type Row = ReturnType<typeof EvidenceSchema.parse>["results"][number];
const axes = ["facts", "state", "permissions", "visibility"] as const;
const version = "isolated.starter.v1";
function runCase(
  candidate: ParsedCandidate,
  c: Plan["cases"][number],
  problem: string | undefined,
  save: (value: Uint8Array) => string,
): Row {
  const { caseId, branch, scope, expectedRevision, expectedSha256, environment } = c;
  const base = { caseId, branch, scope, expectedRevision, expectedSha256, environment };
  const selected = resolveCase(c);
  if (!selected || problem)
    return {
      ...base,
      status: "blocked",
      firstDifference: problem ?? "expectation:" + caseId + "/" + branch,
      inputSha256: null,
      actualSha256: null,
      assertions: {
        facts: "blocked",
        state: "blocked",
        permissions: "blocked",
        visibility: "blocked",
      },
    };
  const context = { candidateDigest: candidate.header.candidateDigest, caseId, branch };
  const trials: Trial[] = [];
  const configurations: TrialOptions[] = [];
  const start: StartTrial = (options) => {
    configurations.push(options);
    const t = new Trial(catalog(candidate), options);
    trials.push(t);
    return t;
  };
  function capture(result: Record<string, unknown>, partial = false) {
    const trace = trials.map((t) => t.evidence(partial));
    const inputs = canonicalBytes({
      ...context,
      configurations,
      trials: trace.map((t) => t.input),
    });
    const actual = canonicalBytes({ ...context, ...result, trials: trace.map((t) => t.actual) });
    return { inputSha256: save(inputs), actualSha256: save(actual) };
  }
  try {
    const target = expected(selected);
    const { observations } = observe(start, candidate, selected);
    for (const trial of trials) trial.verifyReplay();
    const assertions: Row["assertions"] = {
      facts: "not_run",
      state: "not_run",
      permissions: "not_run",
      visibility: "not_run",
    };
    let firstDifference: string | null = null;
    for (const key of axes) {
      const diff = difference(key, target[key], observations[key]);
      assertions[key] = diff ? "failed" : "passed";
      firstDifference ??= diff;
    }
    const { inputSha256, actualSha256 } = capture({ observations });
    return {
      ...base,
      inputSha256,
      actualSha256,
      status: firstDifference ? "failed" : "passed",
      firstDifference,
      assertions,
    };
  } catch (error) {
    const fault = error instanceof Error ? error.message.slice(0, 500) : "unhandled";
    const axis = error instanceof TrialFailure ? error.axis : undefined;
    const assertions: Row["assertions"] = {
      facts: "incomplete",
      state: "incomplete",
      permissions: "incomplete",
      visibility: "incomplete",
    };
    if (axis) assertions[axis] = "failed";
    return {
      ...base,
      ...capture({ fault }, true),
      status: axis ? "failed" : "incomplete",
      firstDifference: (axis ?? "execution") + ":" + fault,
      assertions,
    };
  }
}
function coverage(candidate: ParsedCandidate, results: Row[]) {
  const { records } = candidate.ledger;
  const verifiedSlots = records.filter(({ source, entry }) =>
    entry.caseIds.every((id) => {
      const indices = candidate.plan.cases.flatMap((c, i) =>
        c.caseId === id && c.blockedPrints.includes(source.printId) ? [i] : [],
      );
      return indices.length > 0 && indices.every((i) => results[i]!.status === "passed");
    }),
  ).length;
  return {
    prints: records.length,
    names: new Set(records.map((r) => r.source.name)).size,
    // The registered starter profile maps exactly one original slot per print.
    requiredSlots: records.length,
    verifiedSlots,
    applicableBranches: candidate.plan.cases.length,
    passedBranches: results.filter((r) => r.status === "passed").length,
    restrictedRelations: candidate.execution.excludedCombinations.length,
    verifiedRestrictions: 0,
    legacySamples: 0,
    legacyStatus: "not_run" as const,
    legacyReason: "no_legacy_case_in_plan",
    unresolved: results
      .filter((r) => r.status !== "passed")
      .map(({ caseId, branch, scope, expectedRevision, status, firstDifference }) => ({
        caseId,
        branch,
        scope,
        expectedRevision,
        status,
        firstDifference,
      })),
  };
}

/** Derived counts are descriptive only. They confer no authority. */
export function evidenceCoverage(files: CandidateFiles, evidence: Uint8Array) {
  return coverage(parseCandidate(files, sha), parseEvidence(files, evidence, sha).report.results);
}

export function verifyCandidate(
  files: CandidateFiles,
  run: VerificationRun,
  source?: ConfirmedSource,
) {
  const candidate = parseCandidate(files, sha);
  const { candidateDigest, runId, operator, recordedAt } = run;
  if (candidate.header.candidateDigest !== candidateDigest)
    throw Error("Unexpected candidate digest");
  const problem = blocker(candidate, source);
  const attachments = new Map<string, Uint8Array>();
  function save(bytes: Uint8Array) {
    const key = sha(bytes);
    attachments.set(key, bytes);
    return key;
  }
  const results = candidate.plan.cases.map((c) => runCase(candidate, c, problem, save));
  const evidence = canonicalBytes({
    schemaVersion: "evidence.v1",
    candidateDigest,
    planDigest: candidate.candidate.body.build.planDigest,
    runId,
    operator,
    recordedAt,
    verifierVersion: version,
    results,
  });
  const linked = parseEvidence(files, evidence, sha);
  return {
    ...linked,
    evidence,
    attachments,
    coverage: coverage(candidate, results),
    authorization: "not_checked" as const,
  };
}

/** Re-execute against trusted expectations. Byte linkage alone is insufficient
 * even for a fully self-consistent, apparently successful report. */
export function recheckEvidence(
  files: CandidateFiles,
  archive: EvidenceFiles,
  pin: EvidencePin,
  source?: ConfirmedSource,
) {
  const parsed = parseEvidence(files, archive.evidence, sha);
  if (
    parsed.candidateDigest !== pin.candidateDigest ||
    parsed.evidenceDigest !== pin.evidenceDigest
  )
    throw Error("Evidence pin mismatch");
  const keys = new Set<string>();
  for (const r of parsed.report.results) {
    for (const key of [r.inputSha256, r.actualSha256]) {
      if (key === null) continue;
      const bytes = archive.attachments.get(key);
      if (!bytes || sha(bytes) !== key) throw Error("Missing or altered attachment");
      keys.add(key);
    }
  }
  if (keys.size !== archive.attachments.size) throw Error("Unexpected attachment");
  const actual = verifyCandidate(files, parsed.report, source);
  if (
    !Buffer.from(actual.evidence).equals(archive.evidence) ||
    actual.attachments.size !== keys.size
  )
    throw Error("Independent evidence mismatch");
  for (const [key, bytes] of actual.attachments) {
    const stored = archive.attachments.get(key);
    if (!stored || !Buffer.from(bytes).equals(stored))
      throw Error("Independent attachment mismatch");
  }
  return { ...parsed, coverage: actual.coverage, authorization: "not_checked" as const };
}

/** Re-open the independent references and confirm the same source and profile
 * when loading an already verified, byte-identical evidence archive. */
export function requireCurrentReview(candidate: ParsedCandidate, source: ConfirmedSource) {
  const problem = blocker(candidate, source);
  if (problem || candidate.plan.cases.some((c) => !resolveCase(c)))
    throw Error("REVIEW_UNAVAILABLE: " + (problem ?? "coverage"));
}
