import { createHash } from "node:crypto";
import { sha256Hex } from "./snapshot.js";
import type { Matrix09CrossCheck, NormalizedPrintArchive, PipelineResult } from "./types.js";

export function digest(value: unknown): string {
  return sha256Hex(JSON.stringify(value));
}

// Feed a line at a time. The full reverse index need not be a single JS string.
export function digestRows(rows: Iterable<unknown>): string {
  const hash = createHash("sha256");
  for (const row of rows) hash.update(JSON.stringify(row)).update("\n");
  return hash.digest("hex");
}

export function archiveDigest(archives: readonly NormalizedPrintArchive[]): string {
  return digestRows(archives.map(({ displayMetadata: _display, ...facts }) => facts));
}

export function matrixDiffDigest(
  check: Matrix09CrossCheck | null,
  sourceSnapshotId: string,
): string | null {
  if (!check) return null;
  return digest({
    sourceSnapshotId,
    added: check.addedPrints,
    missing: check.missingPrints,
    slots: check.slotCountMismatches,
    members: check.memberMismatches,
    signals: check.ruleSignalMismatches,
    changes: Object.entries(check.slotMembers).filter(
      ([, m]) => m.differences.length || m.rawDifferences.length || m.memberId === null,
    ),
  });
}

// A caller cannot promote a lookalike object by copying a successful boolean.
// All evidence used to build files is bound at the producer boundary. The durable
// store additionally verifies every material against an independent commit record.
const issued = new WeakMap<PipelineResult, string>();
function fingerprint(r: PipelineResult): string {
  if (
    r.archives.length !== r.archiveById.size ||
    r.archives.some((a) => r.archiveById.get(a.printId) !== a) ||
    r.snapshot.records.length !== r.snapshot.recordById.size ||
    r.snapshot.records.some((a) => r.snapshot.recordById.get(a.printId) !== a)
  )
    throw new Error("Inconsistent candidate index");
  return digest({
    purpose: r.purpose,
    manifest: r.manifest,
    ids: r.identities,
    gates: r.gates,
    verdict: r.batchIntegrity,
    eligible: r.canHandoff,
    raw: digestRows(r.snapshot.records.map((e) => e.row)),
    scope: r.snapshot.scope,
    source: r.snapshot.digests,
    archives: digestRows(r.archives),
    dependencies: digestRows(r.reverseDependencies),
    matrix: digest(r.matrix09Check),
    decisions: r.decisions,
    issues: r.issues,
    catalog: r.catalog,
    verification: digest(r.verification),
    dictionary: r.dictionaryDigest,
  });
}
export function registerResult(result: PipelineResult): PipelineResult {
  issued.set(result, fingerprint(result));
  return result;
}
export function assertIssued(result: PipelineResult): void {
  if (!issued.has(result) || issued.get(result) !== fingerprint(result)) {
    throw new Error("Unverified or modified pipeline result");
  }
}

const reads = new WeakMap<PipelineResult, { evidence: string; manifestSha256: string }>();
export function recordVerifiedRead(r: PipelineResult, manifestSha256: string): PipelineResult {
  reads.set(r, { evidence: fingerprint(r), manifestSha256 });
  return r;
}
export function verifiedPredecessor(r: PipelineResult): string | null {
  const receipt = reads.get(r);
  if (!receipt) return null;
  if (receipt.evidence !== fingerprint(r)) throw new Error("Modified predecessor evidence");
  return receipt.manifestSha256;
}
