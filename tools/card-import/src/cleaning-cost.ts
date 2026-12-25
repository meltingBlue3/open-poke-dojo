import type { EnergyAttributeCode } from "@open-poke-dojo/engine";
import { isWholeFieldSentinel } from "./text.js";
import type { ParsedCost, ParsedDamage } from "./types.js";
export const VALID_ENERGY_CODES = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
export function parseAttackCost(obj: Record<string, unknown>, key: string): ParsedCost {
  if (!(key in obj)) {
    return {
      raw: null,
      missingness: "missing_key",
      positions: [],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  const rawVal = obj[key];
  if (rawVal === null || rawVal === undefined) {
    return {
      raw: null,
      missingness: "explicit_null",
      positions: [],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  if (typeof rawVal !== "string")
    return { ...parseAttackCost({}, key), missingness: "unparseable" };
  const raw = rawVal;
  if (raw.trim().length === 0) {
    return {
      raw,
      missingness: "empty_or_whitespace",
      positions: [],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  if (isWholeFieldSentinel(raw)) {
    return {
      raw,
      missingness: "sentinel",
      positions: [raw],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  return parseCostTokens(raw);
}
function parseCostTokens(raw: string): ParsedCost {
  const positions = raw.split(",");
  const knownCodes: EnergyAttributeCode[] = [];
  const unknownTokens: string[] = [];
  let hasTrailingEmpty = false;
  let hasMixedSentinel = false;
  let hasCode12 = false;

  for (let i = 0; i < positions.length; i += 1) {
    const tok = positions[i]!.trim();
    if (tok === "") {
      if (i === positions.length - 1) hasTrailingEmpty = true;
      unknownTokens.push("");
      continue;
    }
    if (isWholeFieldSentinel(tok)) {
      if (positions.length > 1) hasMixedSentinel = true;
      unknownTokens.push(tok);
      continue;
    }
    if (/^[1-9]\d*$/.test(tok)) {
      const n = Number(tok);
      if (VALID_ENERGY_CODES.has(n)) {
        knownCodes.push(n as EnergyAttributeCode);
      } else {
        if (n === 12) hasCode12 = true;
        unknownTokens.push(tok);
      }
      continue;
    }
    unknownTokens.push(tok);
  }

  const parseComplete =
    unknownTokens.length === 0 && !hasTrailingEmpty && !hasMixedSentinel && !hasCode12;

  return {
    raw,
    missingness: parseComplete ? "present" : "unparseable",
    positions,
    knownCodes,
    unknownTokens,
    hasTrailingEmpty,
    hasMixedSentinel,
    hasCode12,
    parseComplete,
  };
}
export function parseLiteralDamage(obj: Record<string, unknown>, key: string): ParsedDamage {
  if (!(key in obj)) {
    return { raw: null, missingness: "missing_key", kind: "sentinel", baseValue: null };
  }
  const rawVal = obj[key];
  if (rawVal === null || rawVal === undefined) {
    return { raw: null, missingness: "explicit_null", kind: "sentinel", baseValue: null };
  }
  if (typeof rawVal !== "string")
    return { raw: null, missingness: "unparseable", kind: "invalid", baseValue: null };
  const raw = rawVal;
  const trimmed = raw.trim();
  if (trimmed === "" || isWholeFieldSentinel(raw)) {
    return {
      raw,
      missingness: trimmed === "" ? "empty_or_whitespace" : "sentinel",
      kind: "sentinel",
      baseValue: null,
    };
  }
  if (!Number.isSafeInteger(Number(trimmed.replace(/[+×xX*－-]$/u, ""))))
    return { raw, missingness: "unparseable", kind: "invalid", baseValue: null };
  if (/^\d+$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "number", baseValue: Number(trimmed) };
  }
  if (/^\d+\+$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "plus", baseValue: Number(trimmed.slice(0, -1)) };
  }
  if (/^\d+[×xX*]$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "times", baseValue: Number(trimmed.slice(0, -1)) };
  }
  if (/^\d+[-－]$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "minus", baseValue: Number(trimmed.slice(0, -1)) };
  }
  return { raw, missingness: "unparseable", kind: "invalid", baseValue: null };
}
