import type { TrainerSubtype } from "@open-poke-dojo/engine";
import { normalizeLoose, toCodepoints } from "./text.js";
import type { TextSegment, TrainerClassificationResult } from "./types.js";

/**
 * Audited Trainer standard rule sentence dictionary (Spec 13 Appendix 3 §1 & 04-trainer-cards.json).
 * Each entry matches against normalized text while preserving exact codepoint boundaries in raw ruleText.
 */
interface BoilerplateDef {
  readonly id: string;
  readonly role: TextSegment["role"];
  readonly subtype: TrainerSubtype;
  readonly position: "start" | "end" | "any";
  readonly normalizedForms: readonly string[];
}

export const TRAINER_BOILERPLATE_DICTIONARY: readonly BoilerplateDef[] = [
  {
    id: "tool_legacy_attach",
    role: "legacy_tool_attach_boilerplate",
    subtype: "pokemon_tool",
    position: "start",
    normalizedForms: [
      "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具,并保持附加状态。",
      "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。",
    ].map(normalizeLoose),
  },
  {
    id: "tool_new_usage",
    role: "new_tool_boilerplate",
    subtype: "pokemon_tool",
    position: "end",
    normalizedForms: [
      "在自己的回合可以将任意张宝可梦道具卡,放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡,并保持附加状态。",
      "在自己的回合可以将任意张宝可梦道具卡，放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。",
      "在自己的回合可以将任意张宝可梦道具卡放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡,并保持附加状态。",
      "在自己的回合可以将任意张宝可梦道具卡放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。",
    ].map(normalizeLoose),
  },
  {
    id: "supporter_usage",
    role: "supporter_boilerplate",
    subtype: "supporter",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以使用1张支援者卡。",
      "在自己的回合只可以使用1张支援者卡",
    ].map(normalizeLoose),
  },
  {
    id: "item_usage",
    role: "item_boilerplate",
    subtype: "item",
    position: "end",
    normalizedForms: ["在自己的回合可以使用任意张物品卡。"].map(normalizeLoose),
  },
  {
    id: "stadium_v1",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以将1张竞技场卡放到战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合只可以将1张竞技场卡放到战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v2",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合,可以将1张竞技场卡放于战斗场旁。如果有别的竞技场卡被放于场上的话,则将此卡放于弃牌区。无法将同名的竞技场卡放于场上。",
      "在自己的回合，可以将1张竞技场卡放于战斗场旁。如果有别的竞技场卡被放于场上的话，则将此卡放于弃牌区。无法将同名的竞技场卡放于场上。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v3",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合,只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合，只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v4",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v5",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以将1张竞技场卡放到于战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合只可以将1张竞技场卡放到于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
];

const PRISM_STAR_FORMS = [
  "在1副卡组中只能放入1张同名的◇(棱镜之星)卡。这张卡牌不会被放入弃牌区,而会被放入放逐区。",
  "在1副卡组中只能放入1张同名的◇（棱镜之星）卡。这张卡牌不会被放入弃牌区，而会被放入放逐区。",
].map(normalizeLoose);

const RAW_LABEL_TO_SUBTYPE: Readonly<Record<string, TrainerSubtype>> = {
  支援者: "supporter",
  物品: "item",
  宝可梦道具: "pokemon_tool",
  竞技场: "stadium",
};

const RAW_CODE_TO_SUBTYPE: Readonly<Record<string, TrainerSubtype>> = {
  "1": "item",
  "2": "supporter",
  "3": "stadium",
  "4": "pokemon_tool",
};

interface NormalizedMap {
  readonly normalized: string;
  /** For each char index in `normalized`, the original codepoint index in `raw`. */
  readonly rawIndexMap: readonly number[];
  readonly codepoints: readonly string[];
  readonly protectedAt: readonly boolean[];
  readonly conflicts: string[];
}

function buildNormalizedMap(raw: string): NormalizedMap {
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

interface RawSpanMatch {
  readonly start: number;
  readonly end: number;
  readonly role: TextSegment["role"];
  readonly ruleId: string;
  readonly subtype?: TrainerSubtype;
  readonly standalonePipeSegment: boolean;
}

function findSpanInNormalizedMap(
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
    if (idx !== -1) {
      const rawStart = activeOrigIdx[idx]!;
      const rawEnd = activeOrigIdx[idx + form.length - 1]! + 1;
      // Guard P23: reject if immediately enclosed in quotes like 「...」 indicating proprietary quotation
      const prevCp = rawStart > 0 ? nmap.codepoints[rawStart - 1] : undefined;
      const nextCp = rawEnd < nmap.codepoints.length ? nmap.codepoints[rawEnd] : undefined;
      if (nmap.protectedAt[rawStart] || excludedMask.slice(rawStart, rawEnd).some(Boolean))
        continue;
      const prefix = activeStr.slice(0, idx);
      if (
        /(?:[:：]|引用|写着|说明|内容为|原文为|例如|如同|文字为|规则为|如下)[|]*$/u.test(prefix)
      ) {
        nmap.conflicts.push("possible_quotation@" + rawStart);
        continue;
      }
      if (prevCp === "「" || prevCp === "“" || nextCp === "」" || nextCp === "”") {
        continue;
      }
      return { start: rawStart, end: rawEnd, normStart: idx, normEnd: idx + form.length };
    }
  }
  return null;
}

function isStandalonePipeSegment(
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

function isSeparatorCodepoint(cp: string): boolean {
  return (
    cp === "|" || cp === "\n" || cp === "\r" || cp === " " || cp === "\t" || /\p{Cf}/u.test(cp)
  );
}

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
  const cpLen = nmap.codepoints.length;
  const mask = new Array<boolean>(cpLen).fill(false);
  const matches: RawSpanMatch[] = [];
  const conflicts: string[] = [];

  // Step 1: Locate ◇ Prism Star independent rule block (can sit mid-text, e.g., id=579 黑市◇, P24)
  let hasPrismStarBlock = false;
  const prismMatch = findSpanInNormalizedMap(nmap, PRISM_STAR_FORMS, "any", mask);
  if (prismMatch) {
    hasPrismStarBlock = true;
    for (let i = prismMatch.start; i < prismMatch.end; i += 1) mask[i] = true;
    matches.push({
      start: prismMatch.start,
      end: prismMatch.end,
      role: "prism_star_rule",
      ruleId: "prism_star_rule",
      standalonePipeSegment: isStandalonePipeSegment(
        nmap.codepoints,
        prismMatch.start,
        prismMatch.end,
      ),
    });
  }

  // Step 2: Locate start legacy tool attach boilerplate BEFORE stripping anything
  const legacyAttachDef = TRAINER_BOILERPLATE_DICTIONARY[0]!;
  const legacyAttachMatch = findSpanInNormalizedMap(
    nmap,
    legacyAttachDef.normalizedForms,
    "start",
    mask,
  );
  let hasGluedLegacyToolPrefix = false;
  if (legacyAttachMatch) {
    const standalone = isStandalonePipeSegment(
      nmap.codepoints,
      legacyAttachMatch.start,
      legacyAttachMatch.end,
    );
    hasGluedLegacyToolPrefix = !standalone;
    for (let i = legacyAttachMatch.start; i < legacyAttachMatch.end; i += 1) mask[i] = true;
    matches.push({
      start: legacyAttachMatch.start,
      end: legacyAttachMatch.end,
      role: legacyAttachDef.role,
      ruleId: legacyAttachDef.id,
      subtype: legacyAttachDef.subtype,
      standalonePipeSegment: standalone,
    });
  }

  // Step 3: Locate trailing standard boilerplate (check tool_new_usage, supporter, item, stadium v1..v5)
  for (const def of TRAINER_BOILERPLATE_DICTIONARY.slice(1)) {
    const m = findSpanInNormalizedMap(nmap, def.normalizedForms, def.position, mask);
    if (m) {
      const standalone = isStandalonePipeSegment(nmap.codepoints, m.start, m.end);
      for (let i = m.start; i < m.end; i += 1) mask[i] = true;
      const effectiveRole: TextSegment["role"] =
        def.id === "item_usage" && legacyAttachMatch ? "legacy_item_boilerplate" : def.role;
      matches.push({
        start: m.start,
        end: m.end,
        role: effectiveRole,
        ruleId: def.id,
        subtype: def.subtype,
        standalonePipeSegment: standalone,
      });
    }
  }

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

  // Check conflicting boilerplate combinations (e.g., supporter + stadium)
  const nonToolCategories = [
    hasSupporterSentence ? "supporter" : null,
    hasStadiumSentence ? "stadium" : null,
    hasItemSentence && !matchedBoilerplateIds.includes("tool_legacy_attach") ? "item" : null,
  ].filter((x): x is string => x !== null);
  if ((hasToolSentence && nonToolCategories.length > 0) || nonToolCategories.length > 1) {
    conflicts.push(`conflicting_boilerplates: [${matchedBoilerplateIds.join(", ")}]`);
  }

  if (legacyAttachMatch && (!hasItemSentence || matchedBoilerplateIds.includes("tool_new_usage")))
    conflicts.push("incomplete_legacy_tool_structure");
  if ((rawTrainerTypeCode && !codeSubtype) || (trimmedLabel && !labelSubtype))
    conflicts.push("unknown_trainer_subtype");
  if (!matchedBoilerplateIds.length && (!codeSubtype || !labelSubtype))
    conflicts.push("insufficient_classification_evidence");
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
