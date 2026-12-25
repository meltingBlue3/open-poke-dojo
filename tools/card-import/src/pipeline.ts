import { isDeepStrictEqual } from "node:util";
import { PipelineBatchManifestSchema, type RunPurpose } from "@open-poke-dojo/cards";
import { sourceFragments } from "./artifacts.js";
import { cleanSinglePrint } from "./cleaning.js";
import { TRAINER_BOILERPLATE_DICTIONARY } from "./trainer.js";
import {
  applyDecisionsToPrint,
  buildReviewIssues,
  DEFAULT_AUDITED_DECISIONS,
} from "./decisions.js";
import {
  buildCatalogSummary,
  crossCheckAgainstMatrix09,
  evaluateHandoffGates,
  buildReverseDependencies,
} from "./reconcile.js";
import { compareFullAndIncremental, planAndExecuteIncremental } from "./incremental.js";
import { freezeSourceSnapshot, loadRowsFromSqliteReadOnly, deepFreeze } from "./snapshot.js";
import { describeTransition } from "./transition.js";
import { sameCoverage } from "./scope.js";
import {
  digest,
  digestRows,
  archiveDigest,
  matrixDiffDigest,
  registerResult,
  verifiedPredecessor,
} from "./proof.js";
import { processSegment } from "./checkpoint.js";
import {
  CLEANING_RULES_VERSION,
  CORRECTIONS_SCHEMA_VERSION,
  type CorrectionDecision,
  type NormalizedPrintArchive,
  type PipelineResult,
  type RawCardRow,
  type RunIdentities,
  type SourceScopeDeclaration,
  type VerificationReport,
} from "./types.js";

export interface RunPipelineOptions {
  readonly rawRows?: readonly RawCardRow[];
  readonly sqlitePath?: string;
  readonly scope: SourceScopeDeclaration;
  readonly purpose?: RunPurpose;
  readonly decisions?: readonly CorrectionDecision[];
  readonly predecessorBatchId?: string | null;
  readonly matrix09Path?: string;
  readonly attemptId?: string;
  readonly chunkSize?: number;
  readonly checkpointDir?: string;
  readonly previous?: PipelineResult;
  readonly historicalWithdrawnIds?: ReadonlySet<number>;
  readonly signal?: AbortSignal;
}

export { writeBatchArtifacts } from "./artifacts.js";

function initialize(options: RunPipelineOptions) {
  if ((options.rawRows === undefined) === (options.sqlitePath === undefined))
    throw new Error("Provide exactly one source");
  options.signal?.throwIfAborted();
  const purpose = options.purpose ?? "validation_only";
  const decisions = deepFreeze(
    structuredClone(options.decisions ?? options.previous?.decisions ?? DEFAULT_AUDITED_DECISIONS),
  );
  const rows = options.rawRows ?? loadRowsFromSqliteReadOnly(options.sqlitePath!);
  const snapshot = freezeSourceSnapshot(rows, options.scope);
  const { scope, sourceSnapshotId } = snapshot;
  const dictionaryDigest = digest(TRAINER_BOILERPLATE_DICTIONARY);
  const previous = options.previous;
  const predecessorManifestSha256 = previous ? verifiedPredecessor(previous) : null;
  const predecessorBatchId =
    options.predecessorBatchId ?? previous?.identities.confirmedBatchId ?? null;
  const targetMaterialId =
    "target-" +
    digest({
      sourceSnapshotId,
      dictionaryDigest,
      cleaning: CLEANING_RULES_VERSION,
      corrections: CORRECTIONS_SCHEMA_VERSION,
      decisions,
      effectiveAt: scope.effectiveAt,
    }).slice(0, 32);
  const strategy: VerificationReport["strategy"] = previous ? "incremental" : "full";
  const executionPlanId =
    "plan-" +
    digest({
      targetMaterialId,
      predecessorBatchId,
      predecessorManifestSha256,
      purpose,
      strategy,
      scope,
      matrix: !!options.matrix09Path,
    }).slice(0, 32);
  return {
    purpose,
    decisions,
    snapshot,
    scope,
    sourceSnapshotId,
    dictionaryDigest,
    previous,
    predecessorManifestSha256,
    predecessorBatchId,
    targetMaterialId,
    strategy,
    executionPlanId,
  };
}
type PipelineContext = ReturnType<typeof initialize>;
function recomputeFull(options: RunPipelineOptions, context: PipelineContext) {
  const { previous, executionPlanId, snapshot, scope, decisions } = context;
  const chunkSize = options.chunkSize ?? 1000;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error("Invalid chunk size");
  const full: NormalizedPrintArchive[] = [];
  // The control side of an incremental run starts at the raw snapshot and never
  // accepts previously derived segments, relationships or classifications.
  for (let start = 0; start < snapshot.records.length; start += chunkSize) {
    options.signal?.throwIfAborted();
    const chunk = snapshot.records.slice(start, start + chunkSize);
    const result = processSegment(
      previous ? undefined : options.checkpointDir,
      executionPlanId,
      chunk,
      (rec) => applyDecisionsToPrint(rec, cleanSinglePrint(rec), decisions, scope),
    );
    for (const a of result) full.push(a);
  }
  return full;
}
function checkPreviousIdentity(
  previous: PipelineResult,
  context: PipelineContext,
  differences: string[],
) {
  const { scope, predecessorBatchId } = context;
  if (!sameCoverage(previous.snapshot.scope, scope)) differences.push("different_source_coverage");
  if (
    !previous.canHandoff ||
    !previous.identities.confirmedBatchId ||
    previous.identities.confirmedBatchId !== predecessorBatchId
  )
    differences.push("unconfirmed_or_wrong_predecessor");
  if (scope.parentSnapshotId && scope.parentSnapshotId !== previous.snapshot.sourceSnapshotId)
    differences.push("wrong_parent_snapshot");
}
function comparePrevious(
  options: RunPipelineOptions,
  context: PipelineContext,
  full: readonly NormalizedPrintArchive[],
) {
  const {
    previous,
    purpose,
    predecessorBatchId,
    predecessorManifestSha256,
    scope,
    snapshot,
    decisions,
    dictionaryDigest,
  } = context;
  const compareMatrix = (archives: readonly NormalizedPrintArchive[]) =>
    options.matrix09Path ? crossCheckAgainstMatrix09(archives, options.matrix09Path) : null;
  const fullMatrix = compareMatrix(full);
  const fullEdges = buildReverseDependencies(full, fullMatrix?.slotMembers);
  const fullIssues = buildReviewIssues(full);
  const differences: string[] = [];
  if (purpose === "formal" && predecessorBatchId && !predecessorManifestSha256)
    differences.push("verified_predecessor_required");
  if (previous?.matrix09Check && !fullMatrix)
    differences.push("missing_previous_matrix_comparison");
  let inc: ReturnType<typeof planAndExecuteIncremental> | undefined;
  let matrix09Check = fullMatrix;
  if (previous) {
    checkPreviousIdentity(previous, context, differences);
    inc = planAndExecuteIncremental({
      previous,
      nextSnapshot: snapshot,
      decisions,
      rulesOrDictionaryChanged:
        previous.dictionaryDigest !== dictionaryDigest ||
        previous.manifest.cleaningRulesVersion !== CLEANING_RULES_VERSION ||
        previous.manifest.correctionsVersion !== CORRECTIONS_SCHEMA_VERSION,
      ...(options.historicalWithdrawnIds
        ? { historicalWithdrawnIds: options.historicalWithdrawnIds }
        : {}),
    });
    // Resolve the two sets of members independently against the same frozen 09.
    matrix09Check = compareMatrix(inc.archives);
    if (!isDeepStrictEqual(matrix09Check, fullMatrix))
      differences.push("independent_matrix_difference");
    if (matrix09Check)
      inc = {
        ...inc,
        reverseDependencies: buildReverseDependencies(inc.archives, matrix09Check.slotMembers),
      };
    const equivalence = compareFullAndIncremental(
      full,
      fullEdges,
      inc.archives,
      inc.reverseDependencies,
    );
    differences.push(...equivalence.differences);
    if (!isDeepStrictEqual(fullIssues, inc.issues)) differences.push("issue_comparison_failed");
    const expected = [...(scope.withdrawnPrintIds ?? [])].sort((a, b) => a - b);
    if (!isDeepStrictEqual(expected, inc.changes.withdrawnPrintIds))
      differences.push("withdrawal_set_mismatch");
  } else if (scope.parentSnapshotId || scope.withdrawnPrintIds?.length) {
    differences.push("verified_predecessor_required_for_withdrawals_or_parent");
  }
  return { inc, matrix09Check, fullMatrix, fullEdges, fullIssues, differences };
}
/** Create a candidate, never a confirmation. A run without explicit purpose is diagnostic. */
export function runCardPipeline(options: RunPipelineOptions): PipelineResult {
  const context = initialize(options);
  const {
    purpose,
    decisions,
    snapshot,
    scope,
    sourceSnapshotId,
    dictionaryDigest,
    previous,
    predecessorManifestSha256,
    predecessorBatchId,
    targetMaterialId,
    strategy,
    executionPlanId,
  } = context;
  const full = recomputeFull(options, context);
  const { inc, matrix09Check, fullEdges, fullIssues, differences } = comparePrevious(
    options,
    context,
    full,
  );
  const archives = inc?.archives ?? full;
  const issues = inc?.issues ?? fullIssues;
  const reverseDependencies = inc?.reverseDependencies ?? fullEdges;
  const archiveById = new Map(archives.map((a) => [a.printId, a]));
  const verification: VerificationReport = {
    expectedFragmentsSha256: digestRows(sourceFragments({ snapshot, archiveById, matrix09Check })),
    transition: describeTransition(previous, archives, issues),
    strategy,
    differences,
    predecessorManifestSha256,
    changeSet: inc?.changes ?? null,
    recomputed: inc?.changes.recomputedPrintIds ?? archives.map((a) => a.printId),
    reused: inc?.changes.reusedPrintIds ?? [],
    affected: inc?.changes.affectedByReverseDepsPrintIds ?? [],
    matrixDiffSha256: matrixDiffDigest(matrix09Check, sourceSnapshotId),
    expectedDependenciesSha256: digestRows(fullEdges),
  };
  const catalog = buildCatalogSummary(archives);
  const { batchIntegrity, gates } = evaluateHandoffGates({
    snapshot,
    archives,
    catalog,
    reverseDependencies,
    matrix09Check,
    verification,
    purpose,
    predecessorBatchId,
  });
  const canHandoff = purpose === "formal" && batchIntegrity === "valid";
  const identities: RunIdentities = {
    sourceSnapshotId,
    targetMaterialId,
    executionPlanId,
    attemptId: options.attemptId ?? "attempt-" + executionPlanId + "-1",
    confirmedBatchId: null,
  };
  const candidateArchiveSha256 = archiveDigest(archives);
  const batchId =
    "batch-" +
    digest({
      executionPlanId,
      candidateArchiveSha256,
      catalog,
      raw: digestRows(snapshot.records.map((r) => r.row)),
      matrix: digest(matrix09Check),
      verification: digest(verification),
      issues,
      dictionaryDigest,
      gates,
    }).slice(0, 40);
  const manifest = PipelineBatchManifestSchema.parse({
    ...identitiesForManifest(identities),
    batchId,
    predecessorBatchId,
    purpose,
    region: scope.region,
    language: scope.language,
    cleaningRulesVersion: CLEANING_RULES_VERSION,
    correctionsVersion: CORRECTIONS_SCHEMA_VERSION,
    digests: { ...snapshot.digests, candidateArchiveSha256 },
    verdicts: {
      batchIntegrity,
      ruleAdmission: "deferred_to_spec_12",
      readyForAuthoringPrints: archives.filter((a) => a.dataAvailability === "ready_for_authoring")
        .length,
      reviewOrRejectOnlyPrints: archives.filter(
        (a) => a.dataAvailability === "review_or_reject_only",
      ).length,
      withdrawnPrints: inc?.changes.withdrawnPrintIds.length ?? 0,
    },
    gates,
  });
  options.signal?.throwIfAborted();
  return registerResult({
    identities,
    decisions,
    dictionaryDigest,
    verification,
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
  });
}

function identitiesForManifest({
  sourceSnapshotId,
  targetMaterialId,
  executionPlanId,
  attemptId,
}: RunIdentities) {
  return { sourceSnapshotId, targetMaterialId, executionPlanId, attemptId };
}
