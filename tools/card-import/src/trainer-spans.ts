import type { TrainerSubtype } from "@open-poke-dojo/engine";
import { toCodepoints } from "./text.js";
import type { TextSegment } from "./types.js";
export interface NormalizedMap {
  readonly normalized: string;
  /** For each char index in `normalized`, the original codepoint index in `raw`. */
  readonly rawIndexMap: readonly number[];
  readonly codepoints: readonly string[];
  readonly protectedAt: readonly boolean[];
  readonly conflicts: string[];
}

export function buildNormalizedMap(raw: string): NormalizedMap {
  const codepoints = toCodepoints(raw);
  const chars: string[] = [];
  const rawIndexMap: number[] = [];

  for (let i = 0; i < codepoints.length; i += 1) {
    const cp = codepoints[i]!;
    const norm = cp
      .normalize("NFKC")
      .replace(/\p{Cf}/gu, "")
      .replace(/\s+/gu, "");
    // String.indexOf and startsWith use UTF-16 offsets. Map both surrogate units.
    for (let j = 0; j < norm.length; j++) {
      chars.push(norm[j]!);
      rawIndexMap.push(i);
    }
  }
  const closing = new Map(
    Object.entries({
      "「": "」",
      "『": "』",
      "“": "”",
      "（": "）",
      "(": ")",
      "[": "]",
      "【": "】",
      '"': '"',
    }),
  );
  const stack: { close: string; start: number }[] = [];
  const conflicts: string[] = [];
  const protectedAt = codepoints.map((cp, i) => {
    const top = stack.at(-1);
    if (top && top.close.normalize("NFKC") === cp.normalize("NFKC")) stack.pop();
    else if (closing.has(cp)) stack.push({ close: closing.get(cp)!, start: i });
    else if (["」", "』", "”", "）", ")", "]", "】"].includes(cp))
      conflicts.push("unexpected_closer@" + i);
    return top !== undefined;
  });
  for (const entry of stack) conflicts.push("unclosed_delimiter@" + entry.start);
  return { normalized: chars.join(""), rawIndexMap, codepoints, protectedAt, conflicts };
}

export interface RawSpanMatch {
  readonly start: number;
  readonly end: number;
  readonly role: TextSegment["role"];
  readonly ruleId: string;
  readonly subtype?: TrainerSubtype;
  readonly standalonePipeSegment: boolean;
}

function findFormIndex(
  activeStr: string,
  form: string,
  position: "start" | "end" | "any",
  leadTrim: number,
  trailTrim: number,
): number {
  let idx = -1;
  if (position === "start") {
    if (activeStr.startsWith(form, leadTrim)) {
      idx = leadTrim;
    }
  } else if (position === "end") {
    const candidate = trailTrim - form.length;
    if (candidate >= leadTrim && activeStr.startsWith(form, candidate)) {
      idx = candidate;
    }
  } else {
    idx = activeStr.indexOf(form);
  }
  return idx;
}
function rawSpan(
  nmap: NormalizedMap,
  excludedMask: readonly boolean[],
  activeStr: string,
  activeOrigIdx: readonly number[],
  idx: number,
  form: string,
) {
  const rawStart = activeOrigIdx[idx]!;
  const rawEnd = activeOrigIdx[idx + form.length - 1]! + 1;
  // Guard P23: reject if immediately enclosed in quotes like 「...」 indicating proprietary quotation
  const prevCp = rawStart > 0 ? nmap.codepoints[rawStart - 1] : undefined;
  const nextCp = rawEnd < nmap.codepoints.length ? nmap.codepoints[rawEnd] : undefined;
  if (nmap.protectedAt[rawStart] || excludedMask.slice(rawStart, rawEnd).some(Boolean)) return null;
  const prefix = activeStr.slice(0, idx);
  if (/(?:[:：]|引用|写着|说明|内容为|原文为|例如|如同|文字为|规则为|如下)[|]*$/u.test(prefix)) {
    nmap.conflicts.push("possible_quotation@" + rawStart);
    return null;
  }
  if (prevCp === "「" || prevCp === "“" || nextCp === "」" || nextCp === "”") {
    return null;
  }
  return { start: rawStart, end: rawEnd, normStart: idx, normEnd: idx + form.length };
}
export function findSpanInNormalizedMap(
  nmap: NormalizedMap,
  forms: readonly string[],
  position: "start" | "end" | "any",
  excludedMask: readonly boolean[],
): {
  readonly start: number;
  readonly end: number;
  readonly normStart: number;
  readonly normEnd: number;
} | null {
  // Build remaining normalized string excluding masked raw codepoints (e.g., ◇ block)
  const activeChars: string[] = [];
  const activeOrigIdx: number[] = [];
  for (let i = 0; i < nmap.normalized.length; i += 1) {
    const rawIdx = nmap.rawIndexMap[i]!;
    if (!excludedMask[rawIdx]) {
      activeChars.push(nmap.normalized[i]!);
      activeOrigIdx.push(rawIdx);
    }
  }
  const activeStr = activeChars.join("");
  // Also strip leading/trailing '|' when checking start/end anchor positions
  let leadTrim = 0;
  while (leadTrim < activeStr.length && activeStr[leadTrim] === "|") leadTrim += 1;
  let trailTrim = activeStr.length;
  while (trailTrim > leadTrim && activeStr[trailTrim - 1] === "|") trailTrim -= 1;

  for (const form of forms) {
    if (form.length === 0) continue;
    const idx = findFormIndex(activeStr, form, position, leadTrim, trailTrim);
    if (idx !== -1) {
      const span = rawSpan(nmap, excludedMask, activeStr, activeOrigIdx, idx, form);
      if (span) return span;
    }
  }
  return null;
}

export function isStandalonePipeSegment(
  codepoints: readonly string[],
  start: number,
  end: number,
): boolean {
  let i = start - 1;
  while (i >= 0 && /[\s\p{Cf}]/u.test(codepoints[i]!)) i -= 1;
  const leftOk = i < 0 || codepoints[i] === "|";

  let j = end;
  while (j < codepoints.length && /[\s\p{Cf}]/u.test(codepoints[j]!)) j += 1;
  const rightOk = j >= codepoints.length || codepoints[j] === "|";

  return leftOk && rightOk;
}
