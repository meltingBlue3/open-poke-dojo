import { readReviewedMatrixLeadCounts, runCardPipeline } from "@open-poke-dojo/card-import";

/**
 * Raw SQLite preflight, deliberately unconfirmed. Do not construct a fake
 * receipt or call a candidate extractor with process-local import artifacts.
 */
export function rawRecipeCoverageDiagnostic(sqlitePath: string, matrixPath: string) {
  const matrix = readReviewedMatrixLeadCounts(matrixPath);
  const p = runCardPipeline({
    sqlitePath,
    matrix09Path: matrixPath,
    purpose: "validation_only",
    decisions: [],
    scope: {
      sourceSystem: "wishlab-sqlite",
      dataset: "cards",
      region: "CN",
      language: "zh-CN",
      scopeKind: "subset_draft",
      completeCredential: false,
      // No effective-date claim, and no effective-dated corrections are applied.
      effectiveAt: "1970-01-01T00:00:00Z",
    },
  });
  const { catalog, manifest, matrix09Check: checked } = p;
  if (!checked?.trustedBaseline) throw Error("Unrecognized reviewed matrix");
  return {
    kind: "unconfirmed_recipe_source_diagnostic" as const,
    schemaVersion: 1,
    reviewOnly: true,
    sourceBasis: "frozen_sqlite_without_confirmation" as const,
    scopeClaimed: false,
    correctionsApplied: false,
    sourceDigests: {
      printIdsSha256: p.snapshot.digests.printIdsSha256,
      sevenColumnSha256: p.snapshot.digests.sevenColumnSha256,
      projection09Sha256: p.snapshot.digests.projection09Sha256,
    },
    reviewedMatrixSha256: matrix.reviewedMatrixSha256,
    rawPrintCount: catalog.totalPrints,
    rawSlotReferences: catalog.totalSlotRefs,
    uncorrectedSourceReadyPrints: manifest.verdicts.readyForAuthoringPrints,
    uncorrectedSourceRestrictedPrints: manifest.verdicts.reviewOrRejectOnlyPrints,
    matrixComparison: {
      matchedMembers: checked.matchedMembers,
      matchedPrints: checked.matchedPrints,
      matchedTotalSlots: checked.matchedTotalSlots,
      matchedRuleSignalSets: checked.matchedRuleSignalSets,
      addedPrintCount: checked.addedPrints.length,
      missingPrintCount: checked.missingPrints.length,
    },
    matrixLeads: matrix,
  };
}
