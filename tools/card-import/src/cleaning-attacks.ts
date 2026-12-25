import { classifyStringMissingness, normalizeLoose } from "./text.js";
import { parseAttackCost, parseLiteralDamage } from "./cleaning-cost.js";
import type { CleaningContext, ArrayItem } from "./cleaning-context.js";
import type { RawSlotRecord, ParsedCost, ParsedDamage } from "./types.js";
function attackSubtype(
  ctx: CleaningContext,
  { item: atk, path }: ArrayItem,
  slotKey: string,
  nameRes: ReturnType<typeof classifyStringMissingness>,
  textRes: ReturnType<typeof classifyStringMissingness>,
  cost: ParsedCost,
  damage: ParsedDamage,
  hasTextBody: boolean,
): RawSlotRecord["textlessSubtype"] {
  const { pushFinding } = ctx;
  let textlessSubtype: RawSlotRecord["textlessSubtype"];
  if (!hasTextBody) {
    if (
      nameRes.missingness === "sentinel" &&
      damage.missingness === "sentinel" &&
      textRes.missingness === "sentinel"
    ) {
      textlessSubtype = "placeholder";
      pushFinding(
        slotKey,
        path,
        "attack_placeholder_slot",
        "review_notice",
        "Retain placeholder for review only. Never create an attack from this slot.",
        atk,
      );
    } else if (damage.kind === "sentinel") {
      textlessSubtype = "named_no_damage";
      pushFinding(
        slotKey,
        path,
        "attack_named_no_damage",
        "blocking_print",
        `Textless attack '${String(nameRes.value)}' has no damage literal`,
        atk,
      );
    } else if (cost.missingness === "missing_key" || cost.missingness === "explicit_null") {
      textlessSubtype = "numeric_missing_cost";
      pushFinding(
        slotKey,
        `${path}.abilityCost`,
        "attack_numeric_missing_cost",
        "blocking_print",
        `Numeric textless attack '${String(nameRes.value)}' is missing cost`,
        cost.raw,
      );
    } else {
      textlessSubtype = "numeric_with_cost";
    }
  } else if (cost.missingness === "missing_key" || cost.missingness === "explicit_null") {
    pushFinding(
      slotKey,
      `${path}.abilityCost`,
      "attack_missing_cost",
      "blocking_print",
      `Attack '${String(nameRes.value)}' is missing abilityCost`,
      cost.raw,
    );
  }
  return textlessSubtype;
}
function validateAttack(
  { pushFinding, block }: CleaningContext,
  path: string,
  slotKey: string,
  cost: ParsedCost,
  damage: ParsedDamage,
) {
  if (cost.missingness === "sentinel" || cost.missingness === "empty_or_whitespace")
    block(path + ".abilityCost", "attack_cost_malformed", cost.raw, slotKey);
  if (cost.hasTrailingEmpty || cost.hasMixedSentinel) {
    pushFinding(
      slotKey,
      `${path}.abilityCost`,
      "attack_cost_malformed",
      "blocking_print",
      `Malformed attack cost '${String(cost.raw)}'`,
      cost.raw,
    );
  }
  if (cost.hasCode12) {
    pushFinding(
      slotKey,
      `${path}.abilityCost`,
      "attack_cost_code12",
      "blocking_print",
      `Attack cost contains unverified code 12 ('${String(cost.raw)}')`,
      cost.raw,
    );
  } else if (cost.unknownTokens.length > 0 && !cost.hasTrailingEmpty && !cost.hasMixedSentinel) {
    pushFinding(
      slotKey,
      `${path}.abilityCost`,
      "attack_cost_unknown_token",
      "blocking_print",
      `Attack cost contains unknown token(s): ${cost.unknownTokens.join(",")}`,
      cost.raw,
    );
  }
  if (damage.kind === "invalid") {
    pushFinding(
      slotKey,
      `${path}.abilityDamage`,
      "attack_damage_unparseable",
      "blocking_print",
      `Unparseable damage literal '${String(damage.raw)}'`,
      damage.raw,
    );
  }
}
function cleanAttack(ctx: CleaningContext, entry: ArrayItem): RawSlotRecord {
  const { item: atk, order, path } = entry;
  const { printId, block } = ctx;
  const nameRes = classifyStringMissingness(atk, "abilityName", true);
  const textRes = classifyStringMissingness(atk, "abilityText", true);
  const cost = parseAttackCost(atk, "abilityCost");
  const damage = parseLiteralDamage(atk, "abilityDamage");

  const hasTextBody = textRes.missingness === "present";
  const kind = hasTextBody ? "E" : "D";
  const slotKey = `${printId}:${kind}:${order}`;
  const textlessSubtype = attackSubtype(
    ctx,
    entry,
    slotKey,
    nameRes,
    textRes,
    cost,
    damage,
    hasTextBody,
  );
  validateAttack(ctx, path, slotKey, cost, damage);
  if (nameRes.missingness === "sentinel" && textlessSubtype !== "placeholder")
    block(path + ".abilityName", "invalid_attack_name", nameRes.value, slotKey);
  const catalogSignature =
    kind === "E"
      ? JSON.stringify([
          "E",
          normalizeLoose(nameRes.value ?? ""),
          cost.raw ?? "",
          damage.raw ?? "",
          normalizeLoose(textRes.value ?? ""),
        ])
      : JSON.stringify([
          "D",
          nameRes.value ?? "",
          cost.raw ?? "",
          damage.raw ?? "",
          textRes.missingness === "sentinel" ? textRes.value : "",
        ]);

  const slotRec: RawSlotRecord = {
    slotKey,
    printId,
    kind,
    originalOrder: order,
    sourceFieldPath: path,
    rawName: nameRes.value,
    rawText: textRes.value,
    cost,
    damage,
    sentinelRaw: textRes.missingness === "sentinel" ? textRes.value : null,
    catalogSignature,
    ...(textlessSubtype ? { textlessSubtype } : {}),
    ...(textlessSubtype === "placeholder" ? { disposition: "non_action" as const } : {}),
  };
  return slotRec;
}
export function cleanAttacks(ctx: CleaningContext) {
  const { d, printedCategory, arrayItems, block, rawSlots } = ctx;
  // 1) Normal Attacks (`abilityItemList`) — preserve exact array order (P12)
  const rawAttacks = arrayItems(
    "abilityItemList",
    ["abilityName", "abilityText", "abilityDamage", "abilityCost"],
    ["abilityName", "abilityText", "abilityDamage"],
  );
  if (printedCategory === "pokemon" && !rawAttacks.length)
    block("detail.abilityItemList", "missing_attack_slots", d["abilityItemList"]);
  for (const entry of rawAttacks) rawSlots.push(cleanAttack(ctx, entry));
}
