import { z } from "zod";
import type { CardPrintId, CardSupportStatus, TrainerSubtype } from "@open-poke-dojo/engine";

/**
 * Immutable 3-manifest Content Package & Pipeline Handoff schemas (Specs 12 & 13).
 * Never mutates historical releases; validation evidence references frozen candidate digests.
 */

const sha256 = z.string().regex(/^[0-9a-f]{64}$/u, "Expected lowercase SHA-256 hex");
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

export const HandoffGateResultSchema = z
  .object({
    gate: HandoffGateNameSchema,
    passed: z.boolean(),
    evidence: z.string().trim().min(1),
    blockers: z.array(z.string().trim().min(1)),
  })
  .strict()
  .refine(
    (g) => g.passed === (g.blockers.length === 0),
    "The gate verdict contradicts its blockers",
  );
export type HandoffGateResult = z.infer<typeof HandoffGateResultSchema>;

export const PipelineMaterialsSchema = z.strictObject({
  "02-raw-index.jsonl": sha256,
  "03-print-archives.jsonl": sha256,
  "04-source-fragments.jsonl": sha256,
  "05-reverse-dependencies.jsonl": sha256,
  "06-issues-and-decisions.json": sha256,
  "07-reconciliation-handoff.json": sha256,
});

export const PipelineBatchManifestSchema = z
  .object({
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
    digests: z.strictObject({
      printIdsSha256: sha256,
      projection09Sha256: sha256,
      sevenColumnSha256: sha256,
      candidateArchiveSha256: sha256,
    }),
    verdicts: z.strictObject({
      batchIntegrity: BatchIntegrityVerdictSchema,
      ruleAdmission: RuleAdmissionStatusSchema,
      readyForAuthoringPrints: z.number().int().nonnegative(),
      reviewOrRejectOnlyPrints: z.number().int().nonnegative(),
      withdrawnPrints: z.number().int().nonnegative(),
    }),
    materials: PipelineMaterialsSchema.optional(),
    gates: z.array(HandoffGateResultSchema).length(HandoffGateNameSchema.options.length),
  })
  .strict()
  .superRefine(({ gates, verdicts }, ctx) => {
    if (new Set(gates.map((g) => g.gate)).size !== HandoffGateNameSchema.options.length) {
      ctx.addIssue({
        code: "custom",
        path: ["gates"],
        message: "Each handoff gate must appear exactly once",
      });
    }
    if ((verdicts.batchIntegrity === "valid") !== gates.every((g) => g.passed)) {
      ctx.addIssue({
        code: "custom",
        path: ["verdicts", "batchIntegrity"],
        message: "Batch integrity must agree with all gates",
      });
    }
  });
export type PipelineBatchManifest = z.infer<typeof PipelineBatchManifestSchema>;

export const ContentPackageHeaderSchema = z.object({
  packageSeries: z.string().min(1),
  revision: z.string().min(1),
  purpose: RunPurposeSchema,
  predecessorRevision: z.string().nullable(),
  candidateDigest: sha256,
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
