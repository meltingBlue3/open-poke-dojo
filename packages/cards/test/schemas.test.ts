import { describe, expect, it } from "vitest";
import { PipelineBatchManifestSchema } from "../src/index.js";

describe("@open-poke-dojo/cards schemas", () => {
  it("validates a well-formed 7-gate PipelineBatchManifest", () => {
    const hex64 = "a".repeat(64);
    const parsed = PipelineBatchManifestSchema.parse({
      batchId: "batch-001",
      sourceSnapshotId: "snap-001",
      targetMaterialId: "target-001",
      executionPlanId: "plan-001",
      attemptId: "attempt-001",
      predecessorBatchId: null,
      purpose: "formal",
      region: "CN",
      language: "zh-CN",
      cleaningRulesVersion: "13.0.0",
      correctionsVersion: "1.0.0",
      digests: {
        printIdsSha256: hex64,
        projection09Sha256: hex64,
        sevenColumnSha256: hex64,
        candidateArchiveSha256: hex64,
      },
      verdicts: {
        batchIntegrity: "valid",
        ruleAdmission: "deferred_to_spec_12",
        readyForAuthoringPrints: 21331,
        reviewOrRejectOnlyPrints: 365,
        withdrawnPrints: 0,
      },
      gates: [
        { gate: "source", passed: true, evidence: "ok", blockers: [] },
        { gate: "archive", passed: true, evidence: "ok", blockers: [] },
        { gate: "corrections", passed: true, evidence: "ok", blockers: [] },
        { gate: "relations", passed: true, evidence: "ok", blockers: [] },
        { gate: "correctness", passed: true, evidence: "ok", blockers: [] },
        { gate: "isolation", passed: true, evidence: "ok", blockers: [] },
        { gate: "retrievability", passed: true, evidence: "ok", blockers: [] },
      ],
    });
    expect(parsed.verdicts.ruleAdmission).toBe("deferred_to_spec_12");
  });
});
