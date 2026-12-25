import { normalizeRuleText } from "./text.js";
import { parseAttackCost, parseLiteralDamage } from "./cleaning-cost.js";
import type { CleaningContext, ArrayItem } from "./cleaning-context.js";
import type { ParsedCost, ParsedDamage, RuleSignalHit } from "./types.js";
export function cleanFeatures({ d, arrayItems, block, rawSlots, printId }: CleaningContext) {
  // 2) Abilities (`cardFeatureItemList`) — scan across ALL printed categories (captures Fossils 13066-13068!)
  const rawFeatures = arrayItems(
    "cardFeatureItemList",
    ["featureName", "featureDesc"],
    ["featureName", "featureDesc"],
  );
  if (
    "featureFlag" in d &&
    (rawFeatures.length
      ? d["featureFlag"] !== "1"
      : d["featureFlag"] !== "0" && d["featureFlag"] !== "2")
  )
    block("detail.featureFlag", "feature_flag_conflict", d["featureFlag"]);
  for (const { item: feat, order, path } of rawFeatures) {
    const slotKey = `${printId}:F:${order}`;
    const fName = typeof feat["featureName"] === "string" ? feat["featureName"] : null;
    const fDesc = typeof feat["featureDesc"] === "string" ? feat["featureDesc"] : null;

    rawSlots.push({
      slotKey,
      printId,
      kind: "F",
      originalOrder: order,
      sourceFieldPath: path,
      rawName: fName,
      rawText: fDesc,
      catalogSignature: JSON.stringify(["F", fName, fDesc]),
    });
  }
}
function verifyVstarAttack(
  { block, pushFinding }: Pick<CleaningContext, "block" | "pushFinding">,
  sk: Record<string, unknown>,
  path: string,
  slotKey: string,
  skName: string,
  cost: ParsedCost,
  damage: ParsedDamage,
) {
  if (cost.missingness === "missing_key" || cost.missingness === "explicit_null") {
    pushFinding(
      slotKey,
      `${path}.cost`,
      "vstar_attack_missing_cost",
      "blocking_print",
      `Native VSTAR attack power '${skName}' is missing cost`,
      cost.raw,
    );
  } else if (!cost.parseComplete)
    block(path + ".cost", "vstar_attack_invalid_cost", sk["cost"], slotKey);
  if ("damage" in sk && (damage.kind === "invalid" || damage.missingness === "empty_or_whitespace"))
    block(path + ".damage", "vstar_attack_invalid_damage", sk["damage"], slotKey);
}
function cleanSkill(
  { printId, block, pushFinding, rawSlots }: CleaningContext,
  { item: sk, order, path }: ArrayItem,
  ruleSignals: readonly RuleSignalHit[],
) {
  const slotKey = `${printId}:V:${order}`;
  const skType =
    sk["type"] === "ability" ? "attack" : sk["type"] === "feature" ? "feature" : "unknown";
  const skName = typeof sk["name"] === "string" ? sk["name"] : "";
  const skDesc = typeof sk["desc"] === "string" ? sk["desc"] : "";

  if (sk["related"] !== "vstar" || !ruleSignals.some((signal) => signal.id === "R04"))
    block(path + ".related", "invalid_power_identity", sk["related"], slotKey);
  if (skType === "feature" && ("cost" in sk || "damage" in sk))
    block(path, "unexpected_feature_attack_fields", sk, slotKey);
  let cost: ParsedCost | undefined;
  let damage: ParsedDamage | undefined;
  if (skType === "attack") {
    cost = parseAttackCost(sk, "cost");
    damage = parseLiteralDamage(sk, "damage");
    verifyVstarAttack({ block, pushFinding }, sk, path, slotKey, skName, cost, damage);
  } else if (skType === "unknown") {
    pushFinding(
      slotKey,
      `${path}.type`,
      "vstar_unknown_form",
      "blocking_print",
      `Native skill has unknown type '${JSON.stringify(sk["type"])}'`,
      sk["type"],
    );
  }

  rawSlots.push({
    slotKey,
    printId,
    kind: "V",
    originalOrder: order,
    sourceFieldPath: path,
    rawName: skName,
    rawText: skDesc,
    powerForm: skType,
    ...(cost ? { cost } : {}),
    ...(damage ? { damage } : {}),
    catalogSignature: JSON.stringify([
      "V",
      sk["related"] ?? "",
      sk["type"] ?? "",
      skName,
      skDesc,
      cost?.raw ?? null,
      damage?.raw ?? null,
    ]),
  });
}
export function cleanSkills(ctx: CleaningContext, ruleSignals: readonly RuleSignalHit[]) {
  const { d, printId, rawName, arrayItems, pushFinding } = ctx;
  // 3) Native VSTAR Powers (`skills[]`)
  const rawSkills = arrayItems(
    "skills",
    ["related", "type", "name", "desc", "cost", "damage"],
    ["related", "type", "name", "desc"],
  );
  for (const entry of rawSkills) cleanSkill(ctx, entry, ruleSignals);
  // R04 VSTAR print missing native skills slot (e.g., 10205 洗翠 黏美龙VSTAR — never borrow from 10234! P17)
  if (ruleSignals.some((s) => s.id === "R04") && rawSkills.length === 0) {
    pushFinding(
      null,
      "detail.skills",
      "vstar_missing_native_power",
      "blocking_print",
      `VSTAR print ${printId} ('${rawName}') has no native skills[] entry`,
      d["skills"] ?? null,
    );
  }

  // R03 VMAX reward anomaly check (e.g., 11161 捷拉奥拉VMAX writes 2 instead of 3, P26)
  if (ruleSignals.some((s) => s.id === "R03")) {
    const rawRule = typeof d["ruleText"] === "string" ? d["ruleText"] : "";
    const normRule = normalizeRuleText(rawRule);
    if (normRule.includes("当宝可梦VMAX昏厥时") && !normRule.includes("拿取3张奖赏卡")) {
      pushFinding(
        null,
        "detail.ruleText",
        "vmax_reward_text_anomaly",
        "blocking_print",
        `VMAX print ${printId} ('${rawName}') ruleText does not specify 3 prize cards`,
        rawRule,
      );
    }
  }
}
