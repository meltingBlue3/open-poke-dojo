import type { TextSegment } from "./types.js";
import { TRAINER_BOILERPLATE_DICTIONARY, PRISM_STAR_FORMS } from "./trainer-dictionary.js";
import {
  findSpanInNormalizedMap,
  isStandalonePipeSegment,
  type NormalizedMap,
  type RawSpanMatch,
} from "./trainer-spans.js";
export function matchTrainerBoilerplates(nmap: NormalizedMap) {
  const cpLen = nmap.codepoints.length;
  const mask = new Array<boolean>(cpLen).fill(false);
  const matches: RawSpanMatch[] = [];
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
  return {
    matches,
    hasPrismStarBlock,
    hasGluedLegacyToolPrefix,
    hasLegacyAttach: legacyAttachMatch !== null,
  };
}
