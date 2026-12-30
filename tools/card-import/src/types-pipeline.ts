import type { FrozenSourceRowId } from "./types-source.js";
import type { TransitionReport } from "./transition.js";
import type { IncrementalChangeSet } from "./incremental.js";
import type {
  BatchIntegrityVerdict,
  HandoffGateResult,
  PipelineBatchManifest,
  RunPurpose,
} from "@open-poke-dojo/cards";
import type { FrozenSourceSnapshot } from "./types-source.js";
import type { CorrectionDecision, NormalizedPrintArchive, ReviewIssue } from "./types-review.js";
import type { CatalogSummary, ReverseDependencyEdge, Matrix09CrossCheck } from "./types-catalog.js";

export interface RunIdentities {
  readonly sourceSnapshotId: string;
  readonly targetMaterialId: string;
  readonly executionPlanId: string;
  readonly attemptId: string;
  readonly confirmedBatchId: string | null;
}

export interface VerificationReport {
  readonly transition: TransitionReport;
  readonly predecessorManifestSha256: string | null;
  readonly strategy: "full" | "incremental";
  readonly differences: readonly string[];
  readonly recomputed: readonly number[];
  readonly reused: readonly number[];
  readonly affected: readonly number[];
  readonly changeSet: IncrementalChangeSet | null;
  readonly matrixDiffSha256: string | null;
  readonly expectedDependenciesSha256: string;
  readonly expectedFragmentsSha256: string;
}

export interface PipelineResult {
  readonly decisions: readonly CorrectionDecision[];
  readonly dictionaryDigest: string;
  readonly verification: VerificationReport;
  readonly identities: RunIdentities;
  readonly purpose: RunPurpose;
  readonly snapshot: FrozenSourceSnapshot;
  readonly archives: readonly NormalizedPrintArchive[];
  readonly archiveById: ReadonlyMap<FrozenSourceRowId, NormalizedPrintArchive>;
  readonly catalog: CatalogSummary;
  readonly issues: readonly ReviewIssue[];
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
  readonly matrix09Check: Matrix09CrossCheck | null;
  readonly batchIntegrity: BatchIntegrityVerdict;
  readonly gates: readonly HandoffGateResult[];
  readonly manifest: PipelineBatchManifest;
  readonly canHandoff: boolean;
}
