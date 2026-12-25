import type { ConfirmedSource } from "@open-poke-dojo/card-import";
import { createRecipeReporter, listRecipeFamilies, maxRecipePrints } from "./recipes.js";
import { coverageReason } from "./coverage-reasons.js";

type Review = ReturnType<ReturnType<typeof createRecipeReporter>>["prints"][number];
type Counts = { prints: number; rawSlotReferences: number };
type TemplateCounts = { prints: number; attackSlotReferences: number };
const count = (): Counts => ({ prints: 0, rawSlotReferences: 0 });
const add = (counts: Counts, slots: number) => {
  counts.prints++;
  counts.rawSlotReferences += slots;
};
function sorted<V>(counts: Map<string, V>) {
  return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b, "en")));
}
const templates = new Set(["L07@1", "L14@1", "L21@1"]);

function candidateTemplates(review: Extract<Review, { status: "candidate" }>) {
  const found: string[] = [];
  const parameters = review.recipe!.parameters;
  if ("attacks" in parameters) {
    for (const attack of parameters.attacks) {
      // The two initial recipe families did not carry template identifiers.
      if (!attack.template) continue;
      const key = attack.template.id + "@" + attack.template.revision;
      if (!templates.has(key)) throw Error("Unrecognized recipe coverage template");
      found.push(key);
    }
  }
  return found;
}

function accumulator() {
  const sourceReady = count();
  const sourceRestricted = count();
  const candidates = count();
  const needsReview = count();
  const byFamily = new Map(listRecipeFamilies().map(({ id }) => [id, count()]));
  const byTemplate = new Map<string, TemplateCounts>(
    [...templates].map((key) => [key, { prints: 0, attackSlotReferences: 0 }]),
  );
  const reasonCounts = new Map<string, number>();
  function candidate(review: Extract<Review, { status: "candidate" }>, slots: number) {
    add(candidates, slots);
    const family = byFamily.get(review.recipe!.family);
    if (!family) throw Error("Unrecognized recipe coverage family");
    add(family, slots);
    const selected = candidateTemplates(review);
    for (const template of selected) byTemplate.get(template)!.attackSlotReferences++;
    for (const template of new Set(selected)) byTemplate.get(template)!.prints++;
  }
  function reject(review: Review, slots: number) {
    add(needsReview, slots);
    const reasons = (review.diagnostics ?? []).map(({ code }) => coverageReason(code));
    if (!reasons.length) reasons.push("other_review_reason");
    for (const reason of new Set(reasons))
      reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
  }
  return {
    observe(review: Review, archive: ReturnType<ConfirmedSource["readArchive"]>) {
      const slots = archive.rawSlots.length;
      if (archive.dataAvailability === "ready_for_authoring") add(sourceReady, slots);
      else if (archive.dataAvailability === "review_or_reject_only") add(sourceRestricted, slots);
      else throw Error("Unexpected availability in current snapshot");
      if (review.status === "candidate") {
        if (archive.dataAvailability !== "ready_for_authoring") throw Error("Restricted candidate");
        candidate(review, slots);
      } else reject(review, slots);
    },
    summary() {
      return {
        sourceReady,
        sourceRestricted,
        candidates,
        needsReview,
        distinctCandidateFamilies: [...byFamily.values()].filter((v) => v.prints > 0).length,
        distinctCandidateTemplates: [...byTemplate.values()].filter((v) => v.prints > 0).length,
        byFamily: sorted(byFamily),
        byTemplate: sorted(byTemplate),
        reviewReasonPrintCounts: sorted(reasonCounts),
      };
    },
  };
}

/** Detached confirmed source; the same whole-print gate as individual draft reviews. */
export function recipeCoverage(
  source: ConfirmedSource,
  matrixPath: string,
  batchSize = maxRecipePrints,
) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > maxRecipePrints)
    throw Error("Invalid coverage batch size");
  const review = createRecipeReporter(matrixPath);
  const counts = accumulator();
  const { receipt, catalog, manifest } = source;
  // No print can be reviewed in an empty intake; refuse rather than claim a rate.
  if (!source.printIds.length) throw Error("Recipe coverage requires a nonempty source");
  let reviewedMatrixSha256 = "";
  for (let i = 0; i < source.printIds.length; i += batchSize) {
    const report = review(source, source.printIds.slice(i, i + batchSize));
    reviewedMatrixSha256 = report.reviewedMatrixSha256;
    for (const row of report.prints) counts.observe(row, source.readArchive(row.evidence.printId));
  }
  const summary = counts.summary();
  const { sourceReady, sourceRestricted, candidates, needsReview } = summary;
  if (
    candidates.prints + needsReview.prints !== catalog.totalPrints ||
    candidates.rawSlotReferences + needsReview.rawSlotReferences !== catalog.totalSlotRefs ||
    sourceReady.prints !== manifest.verdicts.readyForAuthoringPrints ||
    sourceRestricted.prints !== manifest.verdicts.reviewOrRejectOnlyPrints
  )
    throw Error("Incomplete recipe coverage");
  const { sourceSystem, dataset, region, language, scopeKind, effectiveAt } = receipt.scope;
  return {
    kind: "confirmed_recipe_coverage" as const,
    schemaVersion: 1,
    reviewOnly: true,
    admission: "not_evaluated" as const,
    scope: { sourceSystem, dataset, region, language, scopeKind, effectiveAt },
    pin: {
      confirmedBatchId: receipt.batchId,
      materialBatchId: receipt.materialBatchId,
      manifestSha256: receipt.manifestSha256,
      sourceSnapshotId: receipt.sourceSnapshotId,
      receiptSha256: source.receiptSha256,
      reviewedMatrixSha256,
    },
    total: { prints: catalog.totalPrints, rawSlotReferences: catalog.totalSlotRefs },
    ...summary,
  };
}
