import type { ConfirmedSource } from "@open-poke-dojo/card-import";

// This projection has no dependency on a content package or format resolver.
// Unknown eligibility and unreviewed implementation are not negative verdicts.
const reviewBoundary = {
  eligibility: "unknown",
  implementationReview: "not_reviewed",
} as const;

export function summarizeSource(source: ConfirmedSource) {
  const { receipt, catalog, manifest } = source;
  const { scope } = receipt;
  const openIssues = source.issues.filter((issue) => issue.status === "open");
  const byCode = new Map<string, number>();
  for (const issue of openIssues) byCode.set(issue.code, (byCode.get(issue.code) ?? 0) + 1);
  return {
    schemaVersion: 1,
    kind: "source_inventory" as const,
    pin: {
      confirmedBatchId: receipt.batchId,
      materialBatchId: receipt.materialBatchId,
      manifestSha256: receipt.manifestSha256,
      sourceSnapshotId: receipt.sourceSnapshotId,
      sourceSystem: scope.sourceSystem,
      sourceRevision: scope.attestation?.sourceRevision ?? null,
      dataset: scope.dataset,
      region: scope.region,
      language: scope.language,
      scopeKind: scope.scopeKind,
      sourceEffectiveAt: scope.effectiveAt,
    },
    currentSnapshot: {
      prints: catalog.totalPrints,
      distinctRawNames: catalog.totalRawNames,
      rawSlotReferences: catalog.totalSlotRefs,
      slotsByKind: Object.fromEntries(
        Object.entries(catalog.byKind).map(([key, value]) => [key, value.slotRefs]),
      ),
      readyForAuthoring: manifest.verdicts.readyForAuthoringPrints,
      reviewOrRejectOnly: manifest.verdicts.reviewOrRejectOnlyPrints,
    },
    // On rollback the receipt delta can differ from the restored material's manifest delta.
    withdrawnFromPredecessor: receipt.changes.withdrawnPrintIds.length,
    diagnostics: {
      openIssueGroups: openIssues.length,
      openIssueGroupsByCode: Object.fromEntries(
        [...byCode.keys()].sort().map((k) => [k, byCode.get(k)!]),
      ),
      partialWeaknessPrints: catalog.baseFieldAnomalies.partialWeaknessPrints.length,
      missingRetreatPrints: catalog.baseFieldAnomalies.missingRetreatPrints.length,
    },
    review: { ...reviewBoundary, legalPrintCount: null, playablePrintCount: null },
  };
}

// Confirmed readers freeze this list; avoid rescanning the full corpus on
// every bounded review. Mutable test/diagnostic callers never get a cached set.
const knownIds = new WeakMap<readonly number[], ReadonlySet<number>>();
function knownPrintIds(ids: readonly number[]) {
  const cached = knownIds.get(ids);
  if (cached) return cached;
  const known = new Set(ids);
  if (Object.isFrozen(ids)) knownIds.set(ids, known);
  return known;
}

export function selectPrintIds(source: ConfirmedSource, requested: readonly number[] | "all") {
  const known = knownPrintIds(source.printIds);
  const ids = requested === "all" ? [...known] : [...requested];
  if (requested !== "all" && (!ids.length || new Set(ids).size !== ids.length))
    throw Error("Expected one or more unique print IDs");
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || id < 1)
      throw Error("Expected positive safe integer print IDs");
    if (!known.has(id)) throw Error("Unknown source print: " + id);
  }
  return ids.sort((a, b) => a - b);
}

export function inventoryPrint(source: ConfirmedSource, printId: number) {
  const archive = source.readArchive(printId);
  return {
    kind: "print" as const,
    printId,
    sourceName: archive.rawName,
    yorenCode: archive.yorenCode,
    commodityCode: archive.commodityCode,
    collectionNumber: archive.collectionNumber,
    regulationMarkText: archive.baseFacts.regulationMarkText,
    printedCategory: archive.baseFacts.printedCategory,
    rawSlotReferences: archive.rawSlots.length,
    sourceAvailability: archive.dataAvailability,
    sourceBlockers: [...archive.availabilityBlockers].sort(),
    ...reviewBoundary,
  };
}
