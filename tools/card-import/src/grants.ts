import { codepointLength } from "./text.js";
import type { GrantedPowerClue, GrantEvidence, TextSegment } from "./types.js";

// Only an attached Tool explicitly lending its own printed action qualifies.
// The symbol run is evidence for authoring, never an inferred payment.
const AUTHORIZATION =
  /^(身上放有这张卡牌?的(?:「宝可梦V」|(?:「一击」|「连击」)?宝可梦|，拥有招式「[^」]+」的宝可梦))，可以使用(这个(?:【VSTAR】|VSTAR)力量|这张卡牌上的(?:GX)?招式)。/u;
const TITLE =
  /(?:[|\r\n])\s*(\[特性\]|[●草火水雷超斗恶钢妖龙无]+|(?:【[^】]+】)+)[ \t\u3000]*([^\s|]+)(?:[ \t\u3000]+(\d+[×+-]?))?[ \t\u3000]*(?=[|\r\n]|$)/du;
const LIMIT = /\[对战中，己方的(【VSTAR】力量|VSTAR力量|GX招式)只能使用1次。\]$/u;

export function extractGrant(printId: number, segment: TextSegment): GrantedPowerClue | null {
  const body = segment.rawText;
  const auth = AUTHORIZATION.exec(body);
  if (!auth) return null;
  function evidence(start: number, end: number): GrantEvidence {
    const rawText = body.slice(start, end);
    const offset = segment.span.start + codepointLength(body.slice(0, start));
    return { rawText, span: { start: offset, end: offset + codepointLength(rawText) } };
  }
  function trimmed(start: number, end: number): GrantEvidence | null {
    while (start < end && /[\s|]/u.test(body[start]!)) start++;
    while (start < end && /[\s|]/u.test(body[end - 1]!)) end--;
    return end > start ? evidence(start, end) : null;
  }
  const title = TITLE.exec(body);
  const capture = (index: number) => {
    const pair = title?.indices?.[index];
    return pair ? evidence(pair[0], pair[1]) : null;
  };
  const vstar = auth[2]!.includes("VSTAR");
  const gx = auth[2]!.includes("GX");
  const isFeature = title?.[1] === "[特性]";
  const limit = LIMIT.exec(body);
  const split = body.indexOf("|", auth[0].length);
  // T0511.2 has an effect after the separator but no printed title.
  const headerEnd = title?.index ?? (split < 0 ? body.length : split);
  const effectStart = title ? title.index + title[0].length : headerEnd;
  return {
    printId,
    sourceSlotKey: printId + ":T:1",
    sourcePath: "detail.ruleText",
    powerKind: vstar
      ? isFeature
        ? "vstar_feature"
        : title
          ? "vstar_attack"
          : "other_grant"
      : gx
        ? "gx_attack"
        : "attack",
    matchedSnippet: body,
    authorization: evidence(0, auth[0].length),
    host: evidence(0, auth[1]!.length),
    requirements: trimmed(auth[0].length, headerEnd),
    title: title ? trimmed(title.index, effectStart) : null,
    symbols: isFeature ? null : capture(1),
    name: capture(2),
    damage: capture(3),
    effect: trimmed(effectStart, limit?.index ?? body.length),
    limit: limit ? evidence(limit.index, body.length) : null,
    sharedLimit: limit ? (limit[1] === "GX招式" ? "gx" : "vstar") : null,
  };
}
