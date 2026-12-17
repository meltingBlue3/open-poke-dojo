import type { BatchIntegrityVerdict, HandoffGateResult, RunPurpose } from "@open-poke-dojo/cards";
import type {
  CatalogSummary,
  FrozenSourceSnapshot,
  Matrix09CrossCheck,
  NormalizedPrintArchive,
  ReverseDependencyEdge,
  VerificationReport,
} from "./types.js";
import { buildReverseDependencies, sameDependencies } from "./dependencies.js";
import { normalizeLoose } from "./text.js";
import { isReferenceSnapshot } from "./scope.js";
import { digestRows, matrixDiffDigest } from "./proof.js";

interface GateInputs {
  readonly snapshot: FrozenSourceSnapshot;
  readonly archives: readonly NormalizedPrintArchive[];
  readonly catalog: CatalogSummary;
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
  readonly matrix09Check: Matrix09CrossCheck | null;
  readonly verification?: VerificationReport;
  readonly purpose: RunPurpose;
  readonly predecessorBatchId?: string | null;
}

function checkArchive(arch: NormalizedPrintArchive, snapshot: FrozenSourceSnapshot): string[] {
  const rec = snapshot.recordById.get(arch.printId);
  const problems: string[] = [];
  if (
    !rec ||
    arch.rawName !== (rec.row.name ?? "") ||
    arch.looseName !== normalizeLoose(arch.rawName)
  )
    return ["identity_or_lookup_key_mismatch:" + arch.printId];
  if (rec.crossLocationIssues.length) {
    if (
      arch.rawSlots.length ||
      arch.grantedPowers.length ||
      arch.dataAvailability !== "review_or_reject_only"
    )
      problems.push("conflicting_source_joined:" + arch.printId);
    return problems;
  }
  const detail = rec.parsedDetail ?? {};
  // Derive expected positions directly from the source arrays, before normalisation.
  for (const [field, kinds] of [
    ["abilityItemList", "ED"],
    ["cardFeatureItemList", "F"],
    ["skills", "V"],
  ] as const) {
    const items = detail[field];
    if (!Array.isArray(items)) continue;
    const positions = arch.rawSlots.filter((s) => kinds.includes(s.kind));
    for (const [i, item] of items.entries()) {
      const slot = positions.find((s) => s.originalOrder === i + 1);
      if (!slot || slot.sourceFieldPath !== "detail." + field + "[" + (i + 1) + "]") {
        if (
          arch.dataAvailability === "ready_for_authoring" ||
          !arch.findings.some((f) => f.fieldPath.includes(field))
        )
          problems.push("unaccounted_slot:" + arch.printId + ":" + field + ":" + i);
        continue;
      }
      if (!item || typeof item !== "object") continue;
      const raw = item as Record<string, unknown>;
      const [n, t] =
        field === "skills"
          ? ["name", "desc"]
          : field === "abilityItemList"
            ? ["abilityName", "abilityText"]
            : ["featureName", "featureDesc"];
      if (
        (typeof raw[n] === "string" && raw[n] !== slot.rawName) ||
        (typeof raw[t] === "string" && raw[t] !== slot.rawText)
      )
        problems.push("raw_slot_mismatch:" + slot.slotKey);
    }
  }
  if (arch.trainer) {
    const body = typeof detail["ruleText"] === "string" ? detail["ruleText"] : "";
    let offset = 0;
    for (const s of arch.trainer.segments) {
      if (s.span.start !== offset || s.span.end !== offset + Array.from(s.rawText).length)
        problems.push("invalid_span:" + arch.printId);
      offset = s.span.end;
    }
    if (arch.trainer.segments.map((s) => s.rawText).join("") !== body)
      problems.push("lost_fragment:" + arch.printId);
  }
  return problems;
}

export function evaluateHandoffGates(p: GateInputs): {
  batchIntegrity: BatchIntegrityVerdict;
  gates: HandoffGateResult[];
} {
  const { snapshot, archives, catalog, matrix09Check: m, verification: v } = p;
  const source = [...snapshot.batchBlockingErrors],
    archive: string[] = [],
    corrections: string[] = [],
    relations: string[] = [],
    correctness: string[] = [],
    isolation: string[] = [],
    retrievability: string[] = [];
  const { attestation } = snapshot.scope;
  const pinned = isReferenceSnapshot(snapshot);
  const matrixEvidence = matrixDiffDigest(m, snapshot.sourceSnapshotId);
  const reviewedDiff =
    !!m && !pinned && !!attestation && attestation.approvedMatrixDiffSha256 === matrixEvidence;
  if (p.purpose === "formal") {
    if (snapshot.scope.scopeKind !== "full_snapshot") source.push("formal_requires_full_snapshot");
    if (!attestation && !(pinned && m?.trustedBaseline))
      source.push("missing_independent_source_evidence");
    if (pinned && !m) source.push("reference_snapshot_requires_09");
  }
  if (
    archives.length !== snapshot.records.length ||
    new Set(archives.map((a) => a.printId)).size !== archives.length
  )
    archive.push("archive_member_mismatch");
  if (m) {
    if (!m.trustedBaseline)
      source.push("untrusted_matrix:" + m.baselineMismatches.slice(0, 2).join(","));
    if (!reviewedDiff) {
      if (!m.matchedMembers || !m.matchedPrints || !m.matchedTotalSlots)
        archive.push(
          "matrix09_member_mismatch:" +
            [...m.slotCountMismatches, ...m.memberMismatches].slice(0, 4).join(","),
        );
      if (!m.matchedRuleSignalSets)
        relations.push("matrix09_signal_mismatch:" + m.ruleSignalMismatches.slice(0, 3).join(","));
      if (p.purpose === "formal" && !pinned) source.push("new_snapshot_needs_reviewed_diff");
    }
  }
  for (const a of archives) {
    archive.push(...checkArchive(a, snapshot));
    const resolved = new Set(a.resolvedFindingKeys);
    const blocking = a.findings.filter(
      (f) => f.severity === "blocking_batch" || f.severity === "blocking_print",
    );
    if (blocking.some((f) => f.severity === "blocking_batch"))
      source.push("blocking_print_source:" + a.printId);
    const unresolved = blocking.filter((f) => !resolved.has(f.findingKey));
    if (
      a.dataAvailability === "ready_for_authoring" &&
      (unresolved.length || a.availabilityBlockers.length)
    )
      isolation.push("unresolved_ready:" + a.printId);
    if (a.dataAvailability === "review_or_reject_only" && !a.availabilityBlockers.length)
      isolation.push("restriction_without_reason:" + a.printId);
    for (const d of a.decisionApplications) {
      if (
        d.outcome === "conflict_unresolved" ||
        d.outcome === "rejected_forbidden_scope" ||
        (d.outcome === "applied" && (!d.evidence || d.adoptedValue === undefined))
      )
        corrections.push("unverified_decision:" + a.printId + ":" + d.decisionId);
    }
  }
  const expected = buildReverseDependencies(archives, m?.slotMembers);
  if (!sameDependencies(expected, p.reverseDependencies))
    relations.push("missing_or_changed_reverse_dependency");
  if (v && v.expectedDependenciesSha256 !== digestRows(p.reverseDependencies))
    relations.push("dependency_proof_mismatch");
  if (!v) correctness.push("verification_report_required");
  else {
    correctness.push(...v.differences.slice(0, 10));
    if (v.strategy === "incremental" && (!v.changeSet || !p.predecessorBatchId))
      correctness.push("incremental_prior_required");
    if (v.matrixDiffSha256 !== matrixEvidence) correctness.push("matrix_evidence_mismatch");
  }
  if (
    !snapshot.sourceSnapshotId ||
    snapshot.records.some(
      (r) => typeof r.row.list_json !== "string" || r.row.detail_json === undefined,
    )
  )
    retrievability.push("snapshot_evidence_missing");
  // At this boundary this is a preflight only. The storage receipt is granted after
  // writing, re-reading and checking each file in the actual output directory.
  const gates: HandoffGateResult[] = [];
  const add = (gate: HandoffGateResult["gate"], blockers: string[], evidence: string) =>
    gates.push({ gate, blockers, passed: blockers.length === 0, evidence });
  add(
    "source",
    source,
    "coverage=" +
      (attestation?.sourceRevision ?? (pinned ? "spec13-baseline" : "diagnostic")) +
      ", prints=" +
      snapshot.records.length,
  );
  add(
    "archive",
    archive,
    "slots=" +
      catalog.totalSlotRefs +
      ", groups=" +
      catalog.totalExactCatalogPositions +
      ", matrix=" +
      (m?.matchedMembers
        ? "exact"
        : reviewedDiff
          ? "reviewed-difference"
          : m
            ? "different"
            : "not supplied"),
  );
  add(
    "corrections",
    corrections,
    "applications=" + archives.reduce((n, a) => n + a.decisionApplications.length, 0),
  );
  add("relations", relations, "checked dependency members=" + expected.length);
  add(
    "correctness",
    correctness,
    v?.strategy === "incremental"
      ? "independent full comparison differences=" + v.differences.length
      : "full recomputation, incremental comparison not applicable",
  );
  add(
    "isolation",
    isolation,
    "restricted=" + archives.filter((a) => a.dataAvailability !== "ready_for_authoring").length,
  );
  add(
    "retrievability",
    retrievability,
    "source evidence=" + snapshot.sourceSnapshotId + "; durable readback required at confirmation",
  );
  return { batchIntegrity: gates.every((g) => g.passed) ? "valid" : "invalid_stopped", gates };
}
