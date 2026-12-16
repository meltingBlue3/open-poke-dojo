import { z } from "zod";
import type { CardPrintId, CardSupportStatus, TrainerSubtype } from "@open-poke-dojo/engine";

/**
 * Immutable 3-manifest Content Package & Pipeline Handoff schemas (Specs 12 & 13).
 * Never mutates historical releases; validation evidence references frozen candidate digests.
 */

export const DataAvailabilitySchema = z.enum([
  "ready_for_authoring",
  "review_or_reject_only",
  "withdrawn",
]);
export type DataAvailability = z.infer<typeof DataAvailabilitySchema>;

export const BatchIntegrityVerdictSchema = z.enum(["valid", "invalid_stopped"]);
export type BatchIntegrityVerdict = z.infer<typeof BatchIntegrityVerdictSchema>;

export const RuleAdmissionStatusSchema = z.enum(["deferred_to_spec_12"]);
export type RuleAdmissionStatus = z.infer<typeof RuleAdmissionStatusSchema>;

export const RunPurposeSchema = z.enum(["formal", "validation_only"]);
export type RunPurpose = z.infer<typeof RunPurposeSchema>;

export const HandoffGateNameSchema = z.enum([
  "source",
  "archive",
  "corrections",
  "relations",
  "correctness",
  "isolation",
  "retrievability",
]);
export type HandoffGateName = z.infer<typeof HandoffGateNameSchema>;

export const HandoffGateResultSchema = z.object({
  gate: HandoffGateNameSchema,
  passed: z.boolean(),
  evidence: z.string(),
  blockers: z.array(z.string()),
});
export type HandoffGateResult = z.infer<typeof HandoffGateResultSchema>;

export const PipelineBatchManifestSchema = z.object({
  batchId: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  targetMaterialId: z.string().min(1),
  executionPlanId: z.string().min(1),
  attemptId: z.string().min(1),
  predecessorBatchId: z.string().nullable(),
  purpose: RunPurposeSchema,
  region: z.string().min(1),
  language: z.string().min(1),
  cleaningRulesVersion: z.string().min(1),
  correctionsVersion: z.string().min(1),
  digests: z.object({
    printIdsSha256: z.string().length(64),
    projection09Sha256: z.string().length(64),
    sevenColumnSha256: z.string().length(64),
    candidateArchiveSha256: z.string().length(64),
  }),
  verdicts: z.object({
    batchIntegrity: BatchIntegrityVerdictSchema,
    ruleAdmission: RuleAdmissionStatusSchema,
    readyForAuthoringPrints: z.number().int().nonnegative(),
    reviewOrRejectOnlyPrints: z.number().int().nonnegative(),
    withdrawnPrints: z.number().int().nonnegative(),
  }),
  gates: z.array(HandoffGateResultSchema).length(7),
});
export type PipelineBatchManifest = z.infer<typeof PipelineBatchManifestSchema>;

export const ContentPackageHeaderSchema = z.object({
  packageSeries: z.string().min(1),
  revision: z.string().min(1),
  purpose: RunPurposeSchema,
  predecessorRevision: z.string().nullable(),
  candidateDigest: z.string().length(64),
  sourceBatchId: z.string().min(1),
  specVersion: z.string().min(1),
  region: z.string().min(1),
  language: z.string().min(1),
  format: z.string().min(1),
});
export type ContentPackageHeader = z.infer<typeof ContentPackageHeaderSchema>;

export interface PrintAuthoringSummary {
  readonly printId: CardPrintId;
  readonly rawName: string;
  readonly trainerSubtype?: TrainerSubtype;
  readonly dataAvailability: DataAvailability;
  readonly supportStatus: CardSupportStatus;
}
