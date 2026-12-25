import { isDeepStrictEqual } from "node:util";
import { digest } from "./proof.js";
import type { NormalizedPrintArchive, PipelineResult, ReviewIssue } from "./types.js";

interface FieldChange {
  path: string;
  before: unknown;
  after: unknown;
}

interface EvidenceChange {
  printId: number;
  beforeSha256: string | null;
  afterSha256: string | null;
  fields: FieldChange[];
}

export interface TransitionReport {
  predecessorBatchId: string | null;
  review: { opened: string[]; retained: string[]; retired: string[] };
  evidenceChanges: EvidenceChange[];
}

// The containing batch identifies the new version. Look up printId in either
// archive and hash its non-display fields to check the corresponding pointer.
function evidence(archive: NormalizedPrintArchive) {
  const { displayMetadata: _display, ...facts } = archive;
  const { trainer, rawSlots, decisionApplications, grantedPowers, findings, ...rest } = facts;
  const fields: Record<string, unknown> = {
    ...rest,
    rawSlots: rawSlots.map((slot) => ({
      slotKey: slot.slotKey,
      path: slot.sourceFieldPath,
      sha256: digest(slot),
    })),
    decisionApplications: decisionApplications.map((app) => ({
      decisionId: app.decisionId,
      revision: app.revision,
      slotKey: app.slotKey,
      fieldPath: app.fieldPath,
      outcome: app.outcome,
      sha256: digest(app),
    })),
    grantedPowers: grantedPowers.map((g) => ({
      slotKey: g.sourceSlotKey,
      span: g.authorization.span,
      powerKind: g.powerKind,
      sha256: digest(g),
    })),
    findings: findings.map((f) => ({
      findingKey: f.findingKey,
      fieldPath: f.fieldPath,
      slotKey: f.slotKey,
      sha256: digest(f),
    })),
  };
  if (trainer) {
    const { segments, proprietaryText, legacyBodyKey, cleanBodyKey, ...classification } = trainer;
    fields["trainer.classification"] = classification;
    fields["trainer.segments"] = segments.map(({ rawText, ...position }) => ({
      ...position,
      sha256: digest(rawText),
    }));
    fields["trainer.body"] = digest([proprietaryText, legacyBodyKey, cleanBodyKey]);
  }
  return { sha256: digest(facts), fields };
}

function describeEvidenceChange(
  printId: number,
  old: NormalizedPrintArchive | undefined,
  next: NormalizedPrintArchive | undefined,
): EvidenceChange | null {
  if (old && next) {
    const { displayMetadata: _old, ...oldFacts } = old;
    const { displayMetadata: _next, ...newFacts } = next;
    if (isDeepStrictEqual(oldFacts, newFacts)) return null;
  }
  const before = old ? evidence(old) : null;
  const after = next ? evidence(next) : null;
  const paths = new Set([
    ...Object.keys(before?.fields ?? {}),
    ...Object.keys(after?.fields ?? {}),
  ]);
  const fields: FieldChange[] = [];
  for (const path of [...paths].sort()) {
    const a = before?.fields[path],
      b = after?.fields[path];
    if (!isDeepStrictEqual(a, b)) fields.push({ path, before: a ?? null, after: b ?? null });
  }
  return {
    printId,
    beforeSha256: before?.sha256 ?? null,
    afterSha256: after?.sha256 ?? null,
    fields: structuredClone(fields),
  };
}

export function describeTransition(
  previous: PipelineResult | undefined,
  archives: readonly NormalizedPrintArchive[],
  issues: readonly ReviewIssue[],
): TransitionReport {
  const oldKeys = new Set(previous?.issues.map((i) => i.issueKey));
  const newKeys = new Set(issues.map((i) => i.issueKey));
  const report: TransitionReport = {
    predecessorBatchId: previous?.identities.confirmedBatchId ?? previous?.manifest.batchId ?? null,
    review: {
      opened: [...newKeys].filter((key) => !oldKeys.has(key)).sort(),
      retained: [...newKeys].filter((key) => oldKeys.has(key)).sort(),
      retired: [...oldKeys].filter((key) => !newKeys.has(key)).sort(),
    },
    evidenceChanges: [],
  };
  if (!previous) return report;
  const current = new Map(archives.map((a) => [a.printId, a]));
  const ids = new Set([...previous.archiveById.keys(), ...current.keys()]);
  for (const printId of [...ids].sort((a, b) => a - b)) {
    const change = describeEvidenceChange(
      printId,
      previous.archiveById.get(printId),
      current.get(printId),
    );
    if (change) report.evidenceChanges.push(change);
  }
  return report;
}
