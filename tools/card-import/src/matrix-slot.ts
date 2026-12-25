import { normalizeLoose } from "./text.js";
import type { Row } from "./matrix-baseline.js";
import type { NormalizedPrintArchive, RawSlotRecord } from "./types.js";
export function sourceField(kind: string) {
  switch (kind) {
    case "D":
    case "E":
      return "abilityItemList";
    case "F":
      return "cardFeatureItemList";
    case "V":
      return "skills";
    case "B":
      return "energyType";
    default:
      return "ruleText";
  }
}

export function body(archive: NormalizedPrintArchive, slot: RawSlotRecord) {
  return slot.kind === "T" ? archive.trainer?.legacyBodyKey : slot.rawText;
}

export function compareSlot(
  archive: NormalizedPrintArchive,
  slot: RawSlotRecord,
  row: Row,
  order: number,
) {
  const differences: string[] = [];
  const rawDifferences: string[] = [];
  function check(field: string, expected: unknown, actual: unknown, loose = false) {
    if (expected === actual) return;
    const message = `${field}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
    if (
      loose &&
      typeof expected === "string" &&
      typeof actual === "string" &&
      normalizeLoose(expected) === normalizeLoose(actual)
    ) {
      rawDifferences.push(message);
    } else differences.push(message);
  }
  const kind = row.id.charAt(0);
  const field = sourceField(kind);
  const suffix = field === "energyType" || field === "ruleText" ? "" : `[${order}]`;
  check("printId", archive.printId, slot.printId);
  check("kind", kind, slot.kind);
  check("originalOrder", order, slot.originalOrder);
  check("sourceFieldPath", `detail.${field}${suffix}`, slot.sourceFieldPath);
  check("slotKey", `${archive.printId}:${kind}:${order}`, slot.slotKey);
  check("name", row.n, slot.rawName, kind === "E");
  check("cost", row.cost ?? null, slot.cost?.raw ?? null);
  check("damage", row.dmg ?? null, slot.damage?.raw ?? null);
  compareSlotText(archive, slot, row, kind, check);
  return { differences, rawDifferences };
}

function compareSlotText(
  archive: NormalizedPrintArchive,
  slot: RawSlotRecord,
  row: Row,
  kind: string,
  check: (field: string, expected: unknown, actual: unknown, loose?: boolean) => void,
) {
  if (kind === "E" || kind === "D" || row.k === "力量招式") {
    // The frozen source omits these fields. Explicit null is a different observation.
    if (row.cost == null) check("cost presence", "missing_key", slot.cost?.missingness);
    if (row.dmg == null) check("damage presence", "missing_key", slot.damage?.missingness);
  }
  if (kind === "V") check("powerForm", row.k === "力量特性" ? "feature" : "attack", slot.powerForm);
  if (kind === "B") {
    check("attribute", row.attribute, archive.baseFacts.attributeCode);
    check("text", null, slot.rawText || null);
  } else if (kind === "T") {
    // 04/09 strips boilerplate and normalizes the proprietary text. Prove that
    // the segments refer to this slot, not a stale result for the same name.
    check("segments", slot.rawText ?? "", archive.trainer?.segments.map((s) => s.rawText).join(""));
    check("text", row.t, body(archive, slot), true);
  } else {
    if (kind === "D") check("sentinel", row.sentinel, slot.sentinelRaw);
    // N variants differ even by full-width punctuation. Never fold them.
    check("text", row.sentinel ?? row.t, slot.rawText, kind === "E");
  }
}
