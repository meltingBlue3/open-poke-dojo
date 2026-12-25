import { sha256Hex } from "./snapshot.js";
import { CLEANING_RULES_VERSION } from "./types.js";
import type { CleanedPrintIntermediate } from "./cleaning.js";
import type { CorrectionDecision, FrozenRawRecord, NormalizedPrintArchive } from "./types.js";
import { createDecisionContext, type Environment } from "./decision-context.js";
import { collectMatches } from "./decision-match.js";
import { applyGroups } from "./decision-apply.js";
export { DEFAULT_AUDITED_DECISIONS } from "./decision-defaults.js";
export { buildReviewIssues } from "./decision-issues.js";
export function decisionDigest(printId: number, decisions: readonly CorrectionDecision[]): string {
  return sha256Hex(JSON.stringify(decisions.filter((d) => d.scope.printIds.includes(printId))));
}

export function applyDecisionsToPrint(
  rec: FrozenRawRecord,
  cleaned: CleanedPrintIntermediate,
  decisions: readonly CorrectionDecision[],
  env: Environment,
): NormalizedPrintArchive {
  const ctx = createDecisionContext(rec, cleaned, env);
  const { d, applications, findings, resolved } = ctx;
  const { printId } = rec;
  const l = rec.parsedList ?? {};
  const groups = collectMatches(decisions, ctx);
  const { trainer, baseFacts, grantedPowers } = applyGroups(groups, ctx);
  const availabilityBlockers = findings
    .filter(
      (f) =>
        (f.severity === "blocking_print" || f.severity === "blocking_batch") &&
        !resolved.has(f.findingKey),
    )
    .map((f) => f.code + "@" + (f.slotKey ?? f.fieldPath));
  const dataAvailability =
    availabilityBlockers.length === 0 ? "ready_for_authoring" : "review_or_reject_only";
  const decisionInputDigest = decisionDigest(printId, decisions);
  const reviewContext = sha256Hex(
    JSON.stringify([
      CLEANING_RULES_VERSION,
      env.sourceSystem,
      env.dataset,
      env.region,
      env.language,
      rec.row.name,
      rec.row.card_type,
      rec.row.commodity_code,
      rec.row.yoren_code,
      d["collectionNumber"],
      d["cardName"],
    ]),
  );
  return {
    printId: rec.printId,
    rawName: cleaned.rawName,
    looseName: cleaned.looseName,
    yorenCode: rec.row.yoren_code,
    commodityCode: rec.row.commodity_code,
    collectionNumber: typeof d["collectionNumber"] === "string" ? d["collectionNumber"] : null,
    nameSamePokemonId:
      l["nameSamePokemonId"] !== undefined && l["nameSamePokemonId"] !== null
        ? String(l["nameSamePokemonId"])
        : d["nameSamePokemonId"] !== undefined && d["nameSamePokemonId"] !== null
          ? String(d["nameSamePokemonId"])
          : null,
    baseFacts,
    decisionInputDigest,
    reviewContext,
    resolvedFindingKeys: [...resolved],
    rawSlots: cleaned.rawSlots,
    ...(trainer ? { trainer } : {}),
    grantedPowers: trainer && trainer.adoptedSubtype !== "pokemon_tool" ? [] : grantedPowers,
    ruleSignals: cleaned.ruleSignals,
    findings,
    decisionApplications: applications,
    dataAvailability,
    availabilityBlockers,
    displayMetadata: {
      imageUrl: rec.row.image_url,
      cdnImageUrl: rec.row.cdn_image_url,
      localImagePath: rec.row.local_image_path,
      updatedAt: rec.row.updated_at,
    },
  };
}
