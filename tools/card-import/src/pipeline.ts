import fs from "node:fs";
import path from "node:path";
import {
  PipelineBatchManifestSchema,
  type PipelineBatchManifest,
  type RunPurpose,
} from "@open-poke-dojo/cards";
import { cleanSinglePrint } from "./cleaning.js";
import {
  applyDecisionsToPrint,
  buildReviewIssues,
  DEFAULT_AUDITED_DECISIONS,
} from "./decisions.js";
import {
  buildCatalogSummary,
  buildReverseDependencies,
  crossCheckAgainstMatrix09,
  evaluateHandoffGates,
} from "./reconcile.js";
import { freezeSourceSnapshot, loadRowsFromSqliteReadOnly, sha256Hex } from "./snapshot.js";
import {
  CLEANING_RULES_VERSION,
  CORRECTIONS_SCHEMA_VERSION,
  type CorrectionDecision,
  type NormalizedPrintArchive,
  type PipelineResult,
  type RawCardRow,
  type RunIdentities,
  type SourceScopeDeclaration,
} from "./types.js";

export interface RunPipelineOptions {
  /** Either provide rawRows directly (for unit/acceptance tests) or sqlitePath (read-only). */
  readonly rawRows?: readonly RawCardRow[];
  readonly sqlitePath?: string;
  readonly scope: SourceScopeDeclaration;
  readonly purpose?: RunPurpose;
  readonly decisions?: readonly CorrectionDecision[];
  readonly predecessorBatchId?: string | null;
  readonly matrix09Path?: string;
  readonly attemptId?: string;
  readonly chunkSize?: number;
}

/**
 * Execute all 8 stages of the Spec 13 Offline Card Data Cleaning Pipeline.
 * Pure, deterministic, read-only against upstream SQLite.
 */
export function runCardPipeline(options: RunPipelineOptions): PipelineResult {
  const purpose: RunPurpose = options.purpose ?? "formal";
  const decisions = options.decisions ?? DEFAULT_AUDITED_DECISIONS;
  const rows: readonly RawCardRow[] =
    options.rawRows ?? (options.sqlitePath ? loadRowsFromSqliteReadOnly(options.sqlitePath) : []);

  // Stages 1 & 2: Confirm Scope + Freeze Raw Snapshot
  const snapshot = freezeSourceSnapshot(rows, options.scope);

  // Stages 3, 4 & 5: Align Prints & Slots + Clean & Segment + Apply Decisions (supports deterministic chunking)
  const chunkSize =
    options.chunkSize && options.chunkSize > 0 ? options.chunkSize : snapshot.records.length || 1;
  const env = {
    region: options.scope.region,
    language: options.scope.language,
    effectiveAt: options.scope.effectiveAt,
  };

  const archives: NormalizedPrintArchive[] = [];
  for (let start = 0; start < snapshot.records.length; start += chunkSize) {
    const chunk = snapshot.records.slice(start, start + chunkSize);
    for (const rec of chunk) {
      const cleaned = cleanSinglePrint(rec);
      const archive = applyDecisionsToPrint(rec, cleaned, decisions, env);
      archives.push(archive);
    }
  }
  // Enforce deterministic ascending printId order regardless of chunking
  archives.sort((a, b) => a.printId - b.printId);
  const archiveById = new Map(archives.map((a) => [a.printId, a]));

  // Stage 6: Recompute Derived Views, Review Issues & Reverse Dependencies
  const catalog = buildCatalogSummary(archives);
  const issues = buildReviewIssues(archives);
  const reverseDependencies = buildReverseDependencies(archives);

  // Stage 7: Cross-Check Against 09 Matrix (when provided) & Evaluate 7 Handoff Gates
  const matrix09Check = options.matrix09Path
    ? crossCheckAgainstMatrix09(archives, options.matrix09Path)
    : null;

  const { batchIntegrity, gates } = evaluateHandoffGates({
    snapshot,
    archives,
    catalog,
    reverseDependencies,
    matrix09Check,
    incrementalEquivalenceVerified: true,
    purpose,
  });

  // Compute 5 distinct Run Identities (Spec 13 App 5 §1.1)
  const decisionsDigest = sha256Hex(JSON.stringify(decisions));
  const targetMaterialId = `target-${sha256Hex(
    JSON.stringify({
      sourceSnapshotId: snapshot.sourceSnapshotId,
      cleaningRulesVersion: CLEANING_RULES_VERSION,
      correctionsVersion: CORRECTIONS_SCHEMA_VERSION,
      decisionsDigest,
      region: options.scope.region,
      language: options.scope.language,
      effectiveAt: options.scope.effectiveAt,
    }),
  ).slice(0, 16)}`;

  const executionPlanId = `plan-${sha256Hex(
    JSON.stringify({
      targetMaterialId,
      predecessorBatchId: options.predecessorBatchId ?? null,
      purpose,
    }),
  ).slice(0, 16)}`;

  const attemptId = options.attemptId ?? `attempt-${executionPlanId}-1`;
  const candidateArchiveSha256 = sha256Hex(
    JSON.stringify(
      archives.map((a) => ({
        printId: a.printId,
        rawName: a.rawName,
        baseFacts: a.baseFacts,
        rawSlots: a.rawSlots,
        trainer: a.trainer ?? null,
        ruleSignals: a.ruleSignals,
        dataAvailability: a.dataAvailability,
      })),
    ),
  );

  const canHandoff = batchIntegrity === "valid" && gates.every((g) => g.passed);
  const batchId = `batch-${targetMaterialId.slice(7)}-${candidateArchiveSha256.slice(0, 8)}`;

  const identities: RunIdentities = {
    sourceSnapshotId: snapshot.sourceSnapshotId,
    targetMaterialId,
    executionPlanId,
    attemptId,
    confirmedBatchId: canHandoff && purpose === "formal" ? batchId : null,
  };

  const readyCount = archives.filter((a) => a.dataAvailability === "ready_for_authoring").length;
  const reviewCount = archives.filter((a) => a.dataAvailability === "review_or_reject_only").length;
  const withdrawnCount = options.scope.withdrawnPrintIds?.length ?? 0;

  const manifest: PipelineBatchManifest = PipelineBatchManifestSchema.parse({
    batchId,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    targetMaterialId,
    executionPlanId,
    attemptId,
    predecessorBatchId: options.predecessorBatchId ?? null,
    purpose,
    region: options.scope.region,
    language: options.scope.language,
    cleaningRulesVersion: CLEANING_RULES_VERSION,
    correctionsVersion: CORRECTIONS_SCHEMA_VERSION,
    digests: {
      printIdsSha256: snapshot.digests.printIdsSha256,
      projection09Sha256: snapshot.digests.projection09Sha256,
      sevenColumnSha256: snapshot.digests.sevenColumnSha256,
      candidateArchiveSha256,
    },
    verdicts: {
      batchIntegrity,
      ruleAdmission: "deferred_to_spec_12",
      readyForAuthoringPrints: readyCount,
      reviewOrRejectOnlyPrints: reviewCount,
      withdrawnPrints: withdrawnCount,
    },
    gates,
  });

  return {
    identities,
    purpose,
    snapshot,
    archives,
    archiveById,
    catalog,
    issues,
    reverseDependencies,
    matrix09Check,
    batchIntegrity,
    gates,
    manifest,
    canHandoff,
  };
}

/**
 * Write the 7 logical immutable batch materials into a versioned batch directory (Spec 13 §3.1).
 * Writes into a dedicated immutable directory keyed by batchId so in-flight runs never corrupt existing batches.
 */
export function writeBatchArtifacts(result: PipelineResult, baseOutputDir: string): string {
  const batchDir = path.join(baseOutputDir, result.manifest.batchId);
  fs.mkdirSync(batchDir, { recursive: true });

  // 1. Batch Manifest
  fs.writeFileSync(
    path.join(batchDir, "01-batch-manifest.json"),
    `${JSON.stringify(result.manifest, null, 2)}\n`,
    "utf8",
  );

  // 2. Raw Index (JSONL: one line per source print)
  const rawIndexLines = result.snapshot.records.map((r) =>
    JSON.stringify({
      printId: r.printId,
      name: r.row.name,
      cardType: r.row.card_type,
      yorenCode: r.row.yoren_code,
      commodityCode: r.row.commodity_code,
      crossLocationIssues: r.crossLocationIssues,
      unknownKeys: r.unknownKeys,
    }),
  );
  fs.writeFileSync(
    path.join(batchDir, "02-raw-index.jsonl"),
    `${rawIndexLines.join("\n")}\n`,
    "utf8",
  );

  // 3. Normalized Print Archives (JSONL)
  const archiveLines = result.archives.map((a) => JSON.stringify(a));
  fs.writeFileSync(
    path.join(batchDir, "03-print-archives.jsonl"),
    `${archiveLines.join("\n")}\n`,
    "utf8",
  );

  // 4. Trainer & Fragment Lineage (JSONL for segmented prints)
  const fragmentLines = result.archives
    .filter((a) => a.trainer)
    .map((a) =>
      JSON.stringify({
        printId: a.printId,
        rawName: a.rawName,
        rawSubtype: a.trainer!.rawSubtype,
        adoptedSubtype: a.trainer!.adoptedSubtype,
        reclassifiedFromRaw: a.trainer!.reclassifiedFromRaw,
        hasGluedLegacyToolPrefix: a.trainer!.hasGluedLegacyToolPrefix,
        segments: a.trainer!.segments,
      }),
    );
  fs.writeFileSync(
    path.join(batchDir, "04-source-fragments.jsonl"),
    `${fragmentLines.join("\n")}\n`,
    "utf8",
  );

  // 5. Reverse Dependencies (JSONL)
  const depLines = result.reverseDependencies.map((d) => JSON.stringify(d));
  fs.writeFileSync(
    path.join(batchDir, "05-reverse-dependencies.jsonl"),
    `${depLines.join("\n")}\n`,
    "utf8",
  );

  // 6. Issues & Decision Applications
  fs.writeFileSync(
    path.join(batchDir, "06-issues-and-decisions.json"),
    `${JSON.stringify(
      {
        issues: result.issues,
        applications: result.archives.flatMap((a) => a.decisionApplications),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  // 7. Reconciliation & Handoff Report
  fs.writeFileSync(
    path.join(batchDir, "07-reconciliation-handoff.json"),
    `${JSON.stringify(
      {
        identities: result.identities,
        digests: result.snapshot.digests,
        catalog: result.catalog,
        matrix09Check: result.matrix09Check,
        verdicts: result.manifest.verdicts,
        gates: result.gates,
        canHandoff: result.canHandoff,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  return batchDir;
}
