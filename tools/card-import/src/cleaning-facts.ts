import {
  ENERGY_ATTRIBUTE_BY_CODE,
  type EnergyAttributeCode,
  type EnergyAttributeName,
} from "@open-poke-dojo/engine";
import {
  classifyNumberMissingness,
  classifyStringMissingness,
  isWholeFieldSentinel,
  normalizeLoose,
} from "./text.js";
import { VALID_ENERGY_CODES } from "./cleaning-cost.js";
import type { CleaningContext } from "./cleaning-context.js";
import type { BaseFacts } from "./types.js";
/** Audited Basic Energy name -> attribute code table (Spec 13 Appendix 2 §5 & 05-energy-cards.md). */
export const BASIC_ENERGY_ATTRIBUTE_BY_NAME: Readonly<Record<string, EnergyAttributeCode>> = {
  基本草能量: 1,
  基本火能量: 2,
  基本水能量: 3,
  基本雷能量: 4,
  基本超能量: 5,
  基本斗能量: 6,
  基本恶能量: 7,
  基本钢能量: 8,
  基本妖能量: 9,
};
function basicFields({ d, printedCategory, block }: CleaningContext) {
  const hpRes = classifyNumberMissingness(d, "hp");
  const retreatRes = classifyNumberMissingness(d, "retreatCost");
  const evolveRes = classifyStringMissingness(d, "evolveText");
  const regMarkRes = classifyStringMissingness(d, "regulationMarkText");
  const rawAttrRes = classifyStringMissingness(d, "attribute");
  if (
    (printedCategory === "pokemon" || "hp" in d) &&
    (typeof d["hp"] !== "number" || hpRes.value === null || hpRes.value <= 0)
  )
    block("detail.hp", "invalid_hp", d["hp"]);
  if (
    "retreatCost" in d &&
    (typeof d["retreatCost"] !== "number" || retreatRes.value === null || retreatRes.value < 0)
  )
    block("detail.retreatCost", "invalid_retreat_cost", d["retreatCost"]);
  if (
    printedCategory === "pokemon" &&
    ![
      "基础",
      "1阶进化",
      "2阶进化",
      "V进化",
      "V-UNION",
      "传说",
      "LV.X",
      "M进化",
      "BREAK进化",
    ].includes(evolveRes.value ?? "")
  )
    block("detail.evolveText", "invalid_stage", d["evolveText"]);
  if ((printedCategory === "pokemon" || "attribute" in d) && rawAttrRes.missingness !== "present")
    block("detail.attribute", "invalid_attribute", d["attribute"]);
  return { hpRes, retreatRes, evolveRes, regMarkRes, rawAttrRes };
}
function defenseFields({ d, pushFinding }: CleaningContext) {
  const wt = classifyStringMissingness(d, "weaknessType", true);
  const wf = classifyStringMissingness(d, "weaknessFormula", true);
  const hasWt = wt.missingness === "present";
  const hasWf = wf.missingness === "present";
  const weaknessPairStatus: BaseFacts["weaknessPairStatus"] =
    hasWt && hasWf ? "complete" : !hasWt && !hasWf ? "both_empty" : "partial_anomaly";
  if (weaknessPairStatus === "partial_anomaly") {
    pushFinding(
      null,
      "detail.weakness",
      "weakness_pair_incomplete",
      "blocking_print",
      `Weakness pair incomplete: type=${String(wt.value)} formula=${String(wf.value)}`,
      { weaknessType: wt.value, weaknessFormula: wf.value },
    );
  }

  const rt = classifyStringMissingness(d, "resistanceType", true);
  const rf = classifyStringMissingness(d, "resistanceFormula", true);
  const hasRt = rt.missingness === "present";
  const hasRf = rf.missingness === "present";
  let resistancePairStatus: BaseFacts["resistancePairStatus"] = "both_empty";
  if (hasRt && hasRf) {
    resistancePairStatus = "complete";
  } else if (!hasRt && rf.missingness === "empty_or_whitespace") {
    resistancePairStatus = "empty_string_formula";
  } else if (hasRt || hasRf) {
    resistancePairStatus = "partial_anomaly";
    pushFinding(
      null,
      "detail.resistance",
      "resistance_pair_incomplete",
      "blocking_print",
      `Resistance pair incomplete: type=${String(rt.value)} formula=${String(rf.value)}`,
      { resistanceType: rt.value, resistanceFormula: rf.value },
    );
  }
  return { wt, wf, weaknessPairStatus, rt, rf, resistancePairStatus };
}
function validateRetreat(
  { d, printedCategory, printId, pushFinding }: CleaningContext,
  retreatRes: ReturnType<typeof classifyNumberMissingness>,
) {
  if (
    printedCategory === "pokemon" &&
    retreatRes.missingness !== "present" &&
    retreatRes.missingness !== "explicit_zero"
  ) {
    pushFinding(
      null,
      "detail.retreatCost",
      "missing_retreat_cost",
      "blocking_print",
      `Pokemon print ${printId} missing valid retreatCost (${retreatRes.missingness})`,
      d["retreatCost"] ?? null,
    );
  }
}
function validateEnergy(
  { d, rawName, printedCategory, block }: CleaningContext,
  expectedBasicCode: EnergyAttributeCode | null,
  isBasicEnergy: boolean,
) {
  if (printedCategory === "energy") {
    const special = d["energyType"] === "2" && d["energyTypeText"] === "特殊能量";
    if ((!isBasicEnergy && !special) || isBasicEnergy !== (expectedBasicCode !== null))
      block("detail.energyType", "energy_classification_conflict", {
        name: rawName,
        code: d["energyType"],
        label: d["energyTypeText"],
      });
    if (
      !isBasicEnergy &&
      (typeof d["ruleText"] !== "string" ||
        !normalizeLoose(d["ruleText"].replaceAll("|", "")) ||
        isWholeFieldSentinel(d["ruleText"]))
    )
      block("detail.ruleText", "special_energy_missing_body", d["ruleText"]);
  }
}
function resolveAttribute(
  ctx: CleaningContext,
  rawAttrRes: ReturnType<typeof classifyStringMissingness>,
) {
  const { d, rawName, printedCategory, pushFinding } = ctx;
  let attributeCode: EnergyAttributeCode | null = null;
  let attributeName: EnergyAttributeName | null = null;
  let attributeSource: BaseFacts["attributeSource"] = "missing";

  const rawAttrInt =
    rawAttrRes.missingness === "present" && rawAttrRes.value && /^[1-9]\d*$/.test(rawAttrRes.value)
      ? Number(rawAttrRes.value)
      : null;
  const expectedBasicCode = Object.hasOwn(BASIC_ENERGY_ATTRIBUTE_BY_NAME, rawName)
    ? BASIC_ENERGY_ATTRIBUTE_BY_NAME[rawName]!
    : null;
  const isBasicEnergy =
    printedCategory === "energy" && d["energyType"] === "1" && d["energyTypeText"] === "基本能量";
  validateEnergy(ctx, expectedBasicCode, isBasicEnergy);
  if (rawAttrInt !== null && VALID_ENERGY_CODES.has(rawAttrInt)) {
    if (isBasicEnergy && expectedBasicCode !== null && rawAttrInt !== expectedBasicCode) {
      attributeSource = "conflict";
      pushFinding(
        null,
        "detail.attribute",
        "basic_energy_attribute_conflict",
        "blocking_print",
        `Basic energy '${rawName}' has conflicting raw attribute ${rawAttrInt} vs expected ${expectedBasicCode}`,
        rawAttrRes.value,
      );
    } else {
      attributeCode = rawAttrInt as EnergyAttributeCode;
      attributeName = ENERGY_ATTRIBUTE_BY_CODE[attributeCode];
      attributeSource = "raw";
    }
  } else if (rawAttrRes.missingness === "present") {
    attributeSource = "conflict";
    pushFinding(
      null,
      "detail.attribute",
      "unknown_attribute_code",
      "blocking_print",
      `Unknown attribute code '${String(rawAttrRes.value)}'`,
      rawAttrRes.value,
    );
  } else if (
    isBasicEnergy &&
    expectedBasicCode !== null &&
    rawAttrRes.missingness === "missing_key"
  ) {
    attributeCode = expectedBasicCode;
    attributeName = ENERGY_ATTRIBUTE_BY_CODE[expectedBasicCode];
    attributeSource = "basic_energy_name_map";
  }
  return { attributeCode, attributeName, attributeSource, isBasicEnergy };
}
export function cleanBaseFacts(ctx: CleaningContext): {
  baseFacts: BaseFacts;
  isBasicEnergy: boolean;
} {
  const { printedCategory } = ctx;
  const { hpRes, retreatRes, evolveRes, regMarkRes, rawAttrRes } = basicFields(ctx);
  const { wt, wf, weaknessPairStatus, rt, rf, resistancePairStatus } = defenseFields(ctx);
  validateRetreat(ctx, retreatRes);
  const { attributeCode, attributeName, attributeSource, isBasicEnergy } = resolveAttribute(
    ctx,
    rawAttrRes,
  );
  const currentRoleClues: string[] = [];
  const hasTrainerHpClue =
    printedCategory === "trainer" &&
    (hpRes.missingness === "present" || hpRes.missingness === "explicit_zero");
  if (hasTrainerHpClue) currentRoleClues.push("trainer_with_hp_in_play_clue");
  const baseFacts: BaseFacts = {
    printedCategory,
    hp: hpRes.value,
    hpMissingness: hpRes.missingness,
    attributeCode,
    attributeName,
    attributeSource,
    evolveText: evolveRes.value,
    retreatCost: retreatRes.value,
    retreatMissingness: retreatRes.missingness,
    weaknessType: wt.value,
    weaknessFormula: wf.value,
    weaknessPairStatus,
    resistanceType: rt.value,
    resistanceFormula: rf.value,
    resistancePairStatus,
    regulationMarkText: regMarkRes.value,
    hasTrainerHpClue,
    currentRoleClues,
  };
  return { baseFacts, isBasicEnergy };
}
