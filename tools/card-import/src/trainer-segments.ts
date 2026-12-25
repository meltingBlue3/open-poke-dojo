import { normalizeLoose } from "./text.js";
import type { TextSegment } from "./types.js";
import type { NormalizedMap, RawSpanMatch } from "./trainer-spans.js";
function isSeparatorCodepoint(cp: string): boolean {
  return (
    cp === "|" || cp === "\n" || cp === "\r" || cp === " " || cp === "\t" || /\p{Cf}/u.test(cp)
  );
}
export function segmentTrainer(
  nmap: NormalizedMap,
  matches: RawSpanMatch[],
  hasGluedLegacyToolPrefix: boolean,
) {
  const cpLen = nmap.codepoints.length;
  // Step 5: Build lossless ordered TextSegments covering [0, cpLen) without gaps or overlaps
  const sortedMatches = [...matches].sort((a, b) => a.start - b.start);
  const segments: TextSegment[] = [];
  let cursor = 0;

  const pushUnmatchedRange = (from: number, to: number): void => {
    if (from >= to) return;
    // Split leading/trailing pure separators cleanly from proprietary body
    let bodyStart = from;
    while (bodyStart < to && isSeparatorCodepoint(nmap.codepoints[bodyStart]!)) {
      bodyStart += 1;
    }
    let bodyEnd = to;
    while (bodyEnd > bodyStart && isSeparatorCodepoint(nmap.codepoints[bodyEnd - 1]!)) {
      bodyEnd -= 1;
    }
    if (bodyStart > from) {
      segments.push({
        span: { start: from, end: bodyStart },
        role: "separator",
        rawText: nmap.codepoints.slice(from, bodyStart).join(""),
      });
    }
    if (bodyEnd > bodyStart) {
      segments.push({
        span: { start: bodyStart, end: bodyEnd },
        role: "proprietary_body",
        rawText: nmap.codepoints.slice(bodyStart, bodyEnd).join(""),
      });
    }
    if (to > bodyEnd) {
      segments.push({
        span: { start: bodyEnd, end: to },
        role: "separator",
        rawText: nmap.codepoints.slice(bodyEnd, to).join(""),
      });
    }
  };

  for (const m of sortedMatches) {
    if (m.start > cursor) {
      pushUnmatchedRange(cursor, m.start);
    }
    segments.push({
      span: { start: m.start, end: m.end },
      role: m.role,
      rawText: nmap.codepoints.slice(m.start, m.end).join(""),
      matchedRuleId: m.ruleId,
    });
    cursor = Math.max(cursor, m.end);
  }
  if (cursor < cpLen) {
    pushUnmatchedRange(cursor, cpLen);
  }

  const proprietaryParts = segments
    .filter((s) => s.role === "proprietary_body")
    .map((s) => s.rawText);
  const proprietaryText = proprietaryParts.join("\n");

  // Clean body key: excludes all boilerplate + ◇ block + pipe/newline separators (Spec 13 App 3 §5.2 -> 792 pairs)
  const cleanBodyKey = normalizeLoose(proprietaryParts.join("").replaceAll("|", ""));

  // Legacy 04/09 body key: keeps glued legacy tool attach prefix in proprietary string (Spec 13 App 3 §5.2 -> 795 pairs)
  const legacyParts = segments
    .filter(
      (s) =>
        s.role === "proprietary_body" ||
        (s.role === "legacy_tool_attach_boilerplate" && hasGluedLegacyToolPrefix),
    )
    .map((s) => s.rawText);
  const legacyBodyKey = normalizeLoose(legacyParts.join("").replaceAll("|", ""));
  return { segments, proprietaryText, cleanBodyKey, legacyBodyKey };
}
