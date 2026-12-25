import type { CleaningContext } from "./cleaning-context.js";
import type { FrozenRawRecord } from "./types.js";
export function validateSourceFields(rec: FrozenRawRecord, ctx: CleaningContext): void {
  const { d, block, printedCategory } = ctx;
  for (const uk of rec.unknownKeys)
    block(
      uk,
      "unknown_source_key",
      (uk.startsWith("list.") ? rec.parsedList : d)?.[uk.slice(uk.indexOf(".") + 1)],
    );
  if (
    "cardTypeText" in d &&
    d["cardTypeText"] !== { pokemon: "宝可梦", trainer: "训练家", energy: "能量" }[printedCategory]
  )
    block("detail.cardTypeText", "category_label_conflict", d["cardTypeText"]);
  for (const key of [
    "ruleText",
    "regulationMarkText",
    "regulationMark",
    "evolveText",
    "pokemonCategory",
    "trainerType",
    "trainerTypeText",
    "energyType",
    "energyTypeText",
    "weaknessType",
    "weaknessFormula",
    "resistanceType",
    "resistanceFormula",
  ]) {
    if (key in d && typeof d[key] !== "string")
      block("detail." + key, "invalid_field_type", d[key]);
  }
  for (const [category, keys] of [
    ["trainer", ["trainerType", "trainerTypeText"]],
    ["energy", ["energyType", "energyTypeText"]],
    ["pokemon", ["pokemonType"]],
  ] as const) {
    if (printedCategory !== category)
      for (const key of keys) if (key in d) block("detail." + key, "incompatible_subtype", d[key]);
  }
  validateSignalFields(ctx);
}
function validateSignalFields({ d, block, arrayItems }: CleaningContext): void {
  for (const [key, separator, maximum] of [
    ["pokemonType", "|", 12],
    ["specialCard", ",", 9],
  ] as const) {
    if (!(key in d)) continue;
    const raw = d[key];
    const values = typeof raw === "string" ? raw.split(separator) : [];
    if (
      !values.length ||
      values.some((v) => !/^([1-9]|1[0-2])$/.test(v) || Number(v) > maximum) ||
      values.length !== new Set(values).size
    )
      block("detail." + key, "invalid_signal_codes", raw);
  }
  for (const key of ["weaknessType", "resistanceType"]) {
    if (typeof d[key] === "string" && !/^(?:[1-9]|1[01])$/.test(d[key]))
      block("detail." + key, "invalid_defense_type", d[key]);
  }
  if (typeof d["weaknessFormula"] === "string" && !["×2", "+20"].includes(d["weaknessFormula"]))
    block("detail.weaknessFormula", "invalid_weakness_formula", d["weaknessFormula"]);
  if (
    typeof d["resistanceFormula"] === "string" &&
    !["-20", "-30", ""].includes(d["resistanceFormula"])
  )
    block("detail.resistanceFormula", "invalid_resistance_formula", d["resistanceFormula"]);
  if ("commodityList" in d)
    arrayItems(
      "commodityList",
      ["commodityName", "commodityCode"],
      ["commodityCode", "commodityName"],
    );
}
