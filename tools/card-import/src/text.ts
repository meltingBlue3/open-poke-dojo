import type { MissingnessKind } from "./types.js";

/** Unicode format characters (category Cf), including U+200C ZWNJ / BOM / soft hyphen. */
const UNICODE_CF_RE = /\p{Cf}/gu;
const WHITESPACE_RE = /\s+/gu;
const BRACKETS_RE = /[【】]/gu;

export function toCodepoints(input: string): string[] {
  return Array.from(input);
}

export function codepointLength(input: string): number {
  return Array.from(input).length;
}

export function sliceCodepoints(input: string, start: number, end?: number): string {
  return Array.from(input).slice(start, end).join("");
}

export function hasZeroWidthFormat(input: string): boolean {
  return /\p{Cf}/u.test(input);
}

export function hasLiteralBackslashN(input: string): boolean {
  return input.includes("\\n");
}

export function hasRealNewline(input: string): boolean {
  return input.includes("\n") || input.includes("\r");
}

/**
 * Loose comparison view (Spec 13 Appendix 2 §1.3):
 * NFKC -> remove Unicode Cf -> remove all whitespace. Preserves ASCII case (EX != ex).
 */
export function normalizeLoose(input: string): string {
  return input.normalize("NFKC").replace(UNICODE_CF_RE, "").replace(WHITESPACE_RE, "");
}

/** Retrieval only. Never use this key for catalog membership, offsets or adoption. */
export function lineBreakSearchKey(input: string): string {
  return normalizeLoose(input.replaceAll("\\n", "\n"));
}

/**
 * Rule sentence comparison view (01-rules.json / Spec 13 Appendix 2 §6):
 * NFKC -> remove Unicode Cf -> remove all whitespace -> remove 【】.
 */
export function normalizeRuleText(input: string): string {
  return normalizeLoose(input).replace(BRACKETS_RE, "");
}

/**
 * Strict comparison view: preserves newlines/case/punctuation while tracking Cf separately.
 */
export function normalizeStrict(input: string): string {
  return input.replace(UNICODE_CF_RE, "");
}

/**
 * Field-scoped sentinel check (P06 / P13): only exact whole-field `none` or `NONE`
 * is recognized as a sentinel — never substring matching on real names.
 */
export function isWholeFieldSentinel(value: unknown): value is "none" | "NONE" {
  return value === "none" || value === "NONE";
}

export function classifyStringMissingness(
  obj: Record<string, unknown>,
  key: string,
  allowSentinel = false,
): { readonly missingness: MissingnessKind; readonly value: string | null } {
  if (!(key in obj)) {
    return { missingness: "missing_key", value: null };
  }
  const raw = obj[key];
  if (raw === null || raw === undefined) {
    return { missingness: "explicit_null", value: null };
  }
  if (typeof raw !== "string") {
    return { missingness: "unparseable", value: null };
  }
  if (raw.trim().length === 0) {
    return { missingness: "empty_or_whitespace", value: raw };
  }
  if (allowSentinel && isWholeFieldSentinel(raw)) {
    return { missingness: "sentinel", value: raw };
  }
  return { missingness: "present", value: raw };
}

export function classifyNumberMissingness(
  obj: Record<string, unknown>,
  key: string,
): { readonly missingness: MissingnessKind; readonly value: number | null } {
  if (!(key in obj)) {
    return { missingness: "missing_key", value: null };
  }
  const raw = obj[key];
  if (raw === null || raw === undefined) {
    return { missingness: "explicit_null", value: null };
  }
  if (typeof raw === "string") {
    if (raw.trim().length === 0) {
      return { missingness: "empty_or_whitespace", value: null };
    }
    if (isWholeFieldSentinel(raw)) {
      return { missingness: "sentinel", value: null };
    }
    if (/^-?\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      if (!Number.isSafeInteger(n)) return { missingness: "unparseable", value: null };
      return { missingness: n === 0 ? "explicit_zero" : "present", value: n };
    }
    return { missingness: "unparseable", value: null };
  }
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw)) {
      return { missingness: "unparseable", value: null };
    }
    return { missingness: raw === 0 ? "explicit_zero" : "present", value: raw };
  }
  return { missingness: "unparseable", value: null };
}
