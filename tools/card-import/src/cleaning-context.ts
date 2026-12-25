import type { PrintedCardCategory } from "@open-poke-dojo/engine";
import { normalizeLoose } from "./text.js";
import type { Finding, RawSlotRecord, GrantedPowerClue } from "./types.js";
export type PushFinding = (
  slotKey: string | null,
  fieldPath: string,
  code: string,
  severity: Finding["severity"],
  message: string,
  rawValue: unknown,
) => void;
export type Block = (path: string, code: string, raw: unknown, slot?: string | null) => void;
export interface ArrayItem {
  item: Record<string, unknown>;
  order: number;
  path: string;
}
export interface CleaningContext {
  printId: number;
  rawName: string;
  d: Record<string, unknown>;
  printedCategory: PrintedCardCategory;
  rawSlots: RawSlotRecord[];
  grantedPowers: GrantedPowerClue[];
  pushFinding: PushFinding;
  block: Block;
  arrayItems: (field: string, allowed: string[], required: string[]) => ArrayItem[];
}
export function createFindingSink(printId: number, findings: Finding[]): PushFinding {
  return (
    slotKey: string | null,
    fieldPath: string,
    code: string,
    severity: Finding["severity"],
    message: string,
    rawValue: unknown,
  ): void => {
    findings.push({
      findingKey: `${printId}:${slotKey ?? "print"}:${fieldPath}:${code}`,
      printId,
      slotKey,
      fieldPath,
      code,
      severity,
      message,
      rawValue,
    });
  };
}
export function makeContext(
  printId: number,
  rawName: string,
  d: Record<string, unknown>,
  printedCategory: PrintedCardCategory,
  rawSlots: RawSlotRecord[],
  grantedPowers: GrantedPowerClue[],
  pushFinding: PushFinding,
): CleaningContext {
  function block(path: string, code: string, raw: unknown, slot: string | null = null) {
    pushFinding(slot, path, code, "blocking_print", code + " at " + path, raw ?? null);
  }
  const arrayItems = (field: string, allowed: string[], required: string[]) => {
    const path = "detail." + field;
    const arr = d[field];
    if (!Array.isArray(arr)) {
      if (field in d) block(path, "invalid_array", arr);
      return [];
    }
    return arr.flatMap((entry: unknown, index: number) => {
      const itemPath = path + "[" + (index + 1) + "]";
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        block(itemPath, "invalid_array_member", entry);
        return [];
      }
      const item = entry as Record<string, unknown>;
      for (const key of Object.keys(item)) {
        if (!allowed.includes(key)) block(itemPath + "." + key, "unknown_source_key", item[key]);
        else if (typeof item[key] !== "string" || !normalizeLoose(item[key]))
          block(itemPath + "." + key, "invalid_slot_field", item[key]);
      }
      for (const key of required) {
        if (!(key in item)) block(itemPath + "." + key, "missing_slot_field", null);
      }
      return [{ item, order: index + 1, path: itemPath }];
    });
  };
  return {
    printId,
    rawName,
    d,
    printedCategory,
    rawSlots,
    grantedPowers,
    pushFinding,
    block,
    arrayItems,
  };
}
