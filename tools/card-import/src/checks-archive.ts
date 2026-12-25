import type { NormalizedPrintArchive, FrozenSourceSnapshot } from "./types.js";
import { normalizeLoose } from "./text.js";
export function checkArchive(
  arch: NormalizedPrintArchive,
  snapshot: FrozenSourceSnapshot,
): string[] {
  const rec = snapshot.recordById.get(arch.printId);
  const problems: string[] = [];
  if (
    !rec ||
    arch.rawName !== (rec.row.name ?? "") ||
    arch.looseName !== normalizeLoose(arch.rawName)
  )
    return ["identity_or_lookup_key_mismatch:" + arch.printId];
  if (rec.crossLocationIssues.length) {
    if (
      arch.rawSlots.length ||
      arch.grantedPowers.length ||
      arch.dataAvailability !== "review_or_reject_only"
    )
      problems.push("conflicting_source_joined:" + arch.printId);
    return problems;
  }
  const detail = rec.parsedDetail ?? {};
  checkSlots(arch, detail, problems);
  checkTrainer(arch, detail, problems);
  return problems;
}
function checkSlots(
  arch: NormalizedPrintArchive,
  detail: Record<string, unknown>,
  problems: string[],
) {
  // Derive expected positions directly from the source arrays, before normalisation.
  for (const [field, kinds] of [
    ["abilityItemList", "ED"],
    ["cardFeatureItemList", "F"],
    ["skills", "V"],
  ] as const) {
    const items = detail[field];
    if (Array.isArray(items)) checkSourceSlots(arch, field, kinds, items, problems);
  }
}

function checkSourceSlots(
  arch: NormalizedPrintArchive,
  field: string,
  kinds: string,
  items: readonly unknown[],
  problems: string[],
) {
  const positions = arch.rawSlots.filter((s) => kinds.includes(s.kind));
  for (const [i, item] of items.entries()) {
    const slot = positions.find((s) => s.originalOrder === i + 1);
    if (!slot || slot.sourceFieldPath !== "detail." + field + "[" + (i + 1) + "]") {
      if (
        arch.dataAvailability === "ready_for_authoring" ||
        !arch.findings.some((f) => f.fieldPath.includes(field))
      )
        problems.push("unaccounted_slot:" + arch.printId + ":" + field + ":" + i);
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const [n, t] =
      field === "skills"
        ? ["name", "desc"]
        : field === "abilityItemList"
          ? ["abilityName", "abilityText"]
          : ["featureName", "featureDesc"];
    if (
      (typeof raw[n] === "string" && raw[n] !== slot.rawName) ||
      (typeof raw[t] === "string" && raw[t] !== slot.rawText)
    )
      problems.push("raw_slot_mismatch:" + slot.slotKey);
  }
}
function checkTrainer(
  arch: NormalizedPrintArchive,
  detail: Record<string, unknown>,
  problems: string[],
) {
  if (arch.trainer) {
    const body = typeof detail["ruleText"] === "string" ? detail["ruleText"] : "";
    let offset = 0;
    for (const s of arch.trainer.segments) {
      if (s.span.start !== offset || s.span.end !== offset + Array.from(s.rawText).length)
        problems.push("invalid_span:" + arch.printId);
      offset = s.span.end;
    }
    if (arch.trainer.segments.map((s) => s.rawText).join("") !== body)
      problems.push("lost_fragment:" + arch.printId);
  }
}
