import type { TrainerSubtype } from "@open-poke-dojo/engine";
import { RAW_LABEL_TO_SUBTYPE, RAW_CODE_TO_SUBTYPE } from "./trainer-dictionary.js";
import type { RawSpanMatch } from "./trainer-spans.js";
type Signals = {
  hasToolSentence: boolean;
  hasSupporterSentence: boolean;
  hasStadiumSentence: boolean;
  hasItemSentence: boolean;
};
function adoptSubtype(
  rawSubtype: TrainerSubtype,
  conflicts: string[],
  { hasToolSentence, hasSupporterSentence, hasStadiumSentence, hasItemSentence }: Signals,
) {
  let adoptedSubtype: TrainerSubtype = rawSubtype;
  let reclassifiedFromRaw = false;

  if (conflicts.length === 0) {
    if (hasToolSentence) {
      adoptedSubtype = "pokemon_tool";
      if (rawSubtype === "item") {
        reclassifiedFromRaw = true;
      } else if (rawSubtype !== "pokemon_tool" && rawSubtype !== "unclassified") {
        conflicts.push(`unexpected_tool_reclass_from_${rawSubtype}`);
        adoptedSubtype = "unclassified";
      }
    } else if (hasSupporterSentence) {
      if (rawSubtype !== "supporter" && rawSubtype !== "unclassified") {
        conflicts.push(`boilerplate_raw_conflict: supporter vs ${rawSubtype}`);
      } else {
        adoptedSubtype = "supporter";
      }
    } else if (hasStadiumSentence) {
      if (rawSubtype !== "stadium" && rawSubtype !== "unclassified") {
        conflicts.push(`boilerplate_raw_conflict: stadium vs ${rawSubtype}`);
      } else {
        adoptedSubtype = "stadium";
      }
    } else if (hasItemSentence) {
      if (rawSubtype !== "item" && rawSubtype !== "unclassified") {
        conflicts.push(`boilerplate_raw_conflict: item vs ${rawSubtype}`);
      } else {
        adoptedSubtype = "item";
      }
    }
  }

  if (conflicts.length) adoptedSubtype = "unclassified";
  return { adoptedSubtype, reclassifiedFromRaw };
}
export function classifyTrainer(
  rawTrainerTypeCode: string | null,
  rawTrainerTypeText: string | null,
  matches: RawSpanMatch[],
  hasLegacyAttach: boolean,
) {
  const conflicts: string[] = [];
  // Step 4: Determine raw subtype & adopted subtype
  const trimmedLabel = rawTrainerTypeText?.trim() ?? "";
  const labelSubtype = Object.hasOwn(RAW_LABEL_TO_SUBTYPE, trimmedLabel)
    ? RAW_LABEL_TO_SUBTYPE[trimmedLabel]!
    : null;
  const codeSubtype =
    rawTrainerTypeCode && Object.hasOwn(RAW_CODE_TO_SUBTYPE, rawTrainerTypeCode)
      ? (RAW_CODE_TO_SUBTYPE[rawTrainerTypeCode] ?? null)
      : null;
  const rawSubtype: TrainerSubtype = labelSubtype ?? codeSubtype ?? "unclassified";

  if (labelSubtype && codeSubtype && labelSubtype !== codeSubtype) {
    conflicts.push(`raw_code_label_conflict: code=${rawTrainerTypeCode} label=${trimmedLabel}`);
  }

  const matchedBoilerplateIds = matches
    .filter((m) => m.ruleId !== "prism_star_rule")
    .map((m) => m.ruleId);

  const hasToolSentence =
    matchedBoilerplateIds.includes("tool_legacy_attach") ||
    matchedBoilerplateIds.includes("tool_new_usage");
  const hasSupporterSentence = matchedBoilerplateIds.includes("supporter_usage");
  const hasItemSentence = matchedBoilerplateIds.includes("item_usage");
  const hasStadiumSentence = matchedBoilerplateIds.some((id) => id.startsWith("stadium_"));

  assessConflicts(
    { hasToolSentence, hasSupporterSentence, hasStadiumSentence, hasItemSentence },
    matchedBoilerplateIds,
    hasLegacyAttach,
    rawTrainerTypeCode,
    trimmedLabel,
    codeSubtype,
    labelSubtype,
    conflicts,
  );
  const { adoptedSubtype, reclassifiedFromRaw } = adoptSubtype(rawSubtype, conflicts, {
    hasToolSentence,
    hasSupporterSentence,
    hasStadiumSentence,
    hasItemSentence,
  });
  return { rawSubtype, adoptedSubtype, reclassifiedFromRaw, matchedBoilerplateIds, conflicts };
}
function assessConflicts(
  { hasToolSentence, hasSupporterSentence, hasStadiumSentence, hasItemSentence }: Signals,
  matchedBoilerplateIds: string[],
  hasLegacyAttach: boolean,
  rawTrainerTypeCode: string | null,
  trimmedLabel: string,
  codeSubtype: TrainerSubtype | null,
  labelSubtype: TrainerSubtype | null,
  conflicts: string[],
) {
  // Check conflicting boilerplate combinations (e.g., supporter + stadium)
  const nonToolCategories = [
    hasSupporterSentence ? "supporter" : null,
    hasStadiumSentence ? "stadium" : null,
    hasItemSentence && !matchedBoilerplateIds.includes("tool_legacy_attach") ? "item" : null,
  ].filter((x): x is string => x !== null);
  if ((hasToolSentence && nonToolCategories.length > 0) || nonToolCategories.length > 1) {
    conflicts.push(`conflicting_boilerplates: [${matchedBoilerplateIds.join(", ")}]`);
  }

  if (hasLegacyAttach && (!hasItemSentence || matchedBoilerplateIds.includes("tool_new_usage")))
    conflicts.push("incomplete_legacy_tool_structure");
  if ((rawTrainerTypeCode && !codeSubtype) || (trimmedLabel && !labelSubtype))
    conflicts.push("unknown_trainer_subtype");
  if (!matchedBoilerplateIds.length && (!codeSubtype || !labelSubtype))
    conflicts.push("insufficient_classification_evidence");
}
