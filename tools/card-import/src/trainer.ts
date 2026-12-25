import type { TrainerClassificationResult } from "./types.js";
import { buildNormalizedMap } from "./trainer-spans.js";
import { matchTrainerBoilerplates } from "./trainer-boilerplate.js";
import { classifyTrainer } from "./trainer-classify.js";
import { segmentTrainer } from "./trainer-segments.js";
export { TRAINER_BOILERPLATE_DICTIONARY } from "./trainer-dictionary.js";
/**
 * Spec 13 Appendix 3:
 * 1) Collect all boilerplate evidence & raw category BEFORE stripping any text.
 * 2) Decide adopted trainer subtype (preserving raw & flagging historical tool mislabels).
 * 3) Produce lossless codepoint-indexed segments plus dual body comparison keys (04/09 legacy vs clean).
 */
export function classifyAndSegmentTrainer(
  rawRuleText: string | null,
  rawTrainerTypeCode: string | null,
  rawTrainerTypeText: string | null,
): TrainerClassificationResult {
  const text = rawRuleText ?? "";
  const nmap = buildNormalizedMap(text);
  const { matches, hasPrismStarBlock, hasGluedLegacyToolPrefix, hasLegacyAttach } =
    matchTrainerBoilerplates(nmap);
  const { rawSubtype, adoptedSubtype, reclassifiedFromRaw, matchedBoilerplateIds, conflicts } =
    classifyTrainer(rawTrainerTypeCode, rawTrainerTypeText, matches, hasLegacyAttach);
  const { segments, proprietaryText, cleanBodyKey, legacyBodyKey } = segmentTrainer(
    nmap,
    matches,
    hasGluedLegacyToolPrefix,
  );
  return {
    rawCode: rawTrainerTypeCode,
    rawLabel: rawTrainerTypeText,
    rawSubtype,
    adoptedSubtype,
    reclassifiedFromRaw,
    hasGluedLegacyToolPrefix,
    matchedBoilerplateIds,
    hasStandardSentence: matchedBoilerplateIds.length > 0,
    hasPrismStarBlock,
    missingProprietaryBody: cleanBodyKey.length === 0,
    segments,
    legacyBodyKey,
    cleanBodyKey,
    proprietaryText,
    conflicts: [...new Set([...conflicts, ...nmap.conflicts])],
  };
}
