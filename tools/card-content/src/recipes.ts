import { frozenRowId } from "./source.js";
import { fileURLToPath } from "node:url";
import { readReviewedPrintIndex, type ConfirmedSource } from "@open-poke-dojo/card-import";
import { selectPrintIds } from "./inventory.js";
import {
  startRecipeCheck,
  checkReference,
  checkSourceObjects,
  type ReferenceIndex,
} from "./recipe-checks.js";
import { matchRecipeFamily, type Recipe } from "./recipe-families.js";
export { listRecipeFamilies, type Recipe, type RecipeFamily } from "./recipe-families.js";
type Evidence = ReturnType<ConfirmedSource["readPrint"]>;
let reference: ReferenceIndex | undefined;

function extract(source: ConfirmedSource, print: Evidence, index: ReferenceIndex) {
  const ctx = startRecipeCheck(source, print);
  const { evidence, diagnostics } = ctx;
  function result(recipe?: Recipe) {
    return recipe && !diagnostics.length
      ? { status: "candidate" as const, evidence, recipe }
      : { status: "needs_review" as const, evidence, diagnostics };
  }
  const family = matchRecipeFamily(print.archive.baseFacts.printedCategory, ctx);
  if (!family || diagnostics.length) return result();
  checkReference(ctx, index);
  const checked = checkSourceObjects(ctx, family.category);
  return checked ? result(family.extract(checked)) : result();
}
export const maxRecipePrints = 128;
export function recipeReport(source: ConfirmedSource, requested: readonly string[]) {
  const { receipt: r } = source;
  if (
    r.scope.sourceSystem !== "wishlab-sqlite" ||
    r.scope.dataset !== "cards" ||
    r.scope.region !== "CN" ||
    r.scope.language !== "zh-CN"
  )
    throw Error("Unsupported source scope for CN recipes");
  if (requested.length > maxRecipePrints)
    throw Error("Select at most " + maxRecipePrints + " print IDs per review");
  const selected = selectPrintIds(source, requested);
  const index = (reference ??= readReviewedPrintIndex(
    fileURLToPath(
      new URL("../../../docs/specs/battle-rules/data/09-rule-coverage.json", import.meta.url),
    ),
  ));
  return {
    kind: "card_recipe_review",
    schemaVersion: 1,
    reviewOnly: true,
    pin: {
      confirmedBatchId: r.batchId,
      materialBatchId: r.materialBatchId,
      manifestSha256: r.manifestSha256,
      sourceSnapshotId: r.sourceSnapshotId,
    },
    reviewedMatrixSha256: index.digest,
    sourcePrintCount: source.printIds.length,
    selectedPrintCount: selected.length,
    prints: selected.map((id) => extract(source, source.readPrint(frozenRowId(id)), index)),
  };
}
