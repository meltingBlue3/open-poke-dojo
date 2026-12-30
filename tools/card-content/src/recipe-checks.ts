import {
  isWholeFieldSentinel,
  parseAttackCost,
  type ConfirmedSource,
  type readReviewedPrintIndex,
} from "@open-poke-dojo/card-import";
import type { CardDefinition, EnergyAttributeCode } from "@open-poke-dojo/engine";
import { isDeepStrictEqual } from "node:util";
import { vettedCorrections } from "./recipe-corrections.js";

type Mon = Extract<CardDefinition, { category: "pokemon" }>;
type Evidence = ReturnType<ConfirmedSource["readPrint"]>;
type Diagnostic = { code: string; path: string };
export type ReferenceIndex = ReturnType<typeof readReviewedPrintIndex>;
type Issue = (code: string, path: string) => void;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const between = (n: number | null, min: number, max: number): n is number =>
  n !== null && Number.isSafeInteger(n) && n >= min && n <= max;
const energyCode = (s: string | null) =>
  (s && /^(?:[1-9]|1[01])$/u.test(s) ? Number(s) : null) as EnergyAttributeCode | null;

// Skip known display/identity metadata only. A new field must first be classified here;
// importer acceptance by itself does not prove these two recipes account for it.
const metadata = new Set(
  "id cardName cardType cardTypeText yorenCode commodityCode collectionNumber commodityList commodityCodeImgUrl imgUrl cdnImgUrl rarity rarityText illustratorName collectionFlag anniversaryCode regulationMark regulationMarkText nameSamePokemonId".split(
    " ",
  ),
);
const common = [
  "attribute",
  "ruleText",
  "featureFlag",
  "abilityItemList",
  "cardFeatureItemList",
  "skills",
];
const energyFields = [...common, "energyType", "energyTypeText"];
const monFields = [
  ...common,
  "evolveText",
  "hp",
  "retreatCost",
  "weaknessType",
  "weaknessFormula",
  "resistanceType",
  "resistanceFormula",
  // Intentionally omit conditional lookup inputs (e.g. height, Pokédex
  // category) until recipes can preserve them instead of dropping them.
];
const listMetadata = new Set(
  "id name cardType commodityCode yorenCode nameSamePokemonId imgUrl cdnImgUrl".split(" "),
);

export function startRecipeCheck(source: ConfirmedSource, print: Evidence) {
  const { archive: a, lineage: l } = print;
  const corrections = vettedCorrections(source, print);
  const { printId } = a;
  const diagnostics: Diagnostic[] = [];
  const issue = (code: string, path: string) => diagnostics.push({ code, path });
  const slots = l.slots.map(({ slotKey, sourceFieldPath, originalOrder, memberId }) => ({
    slotKey,
    sourceFieldPath,
    originalOrder,
    memberId,
  }));
  const evidence = {
    printId: "cn:" + printId,
    slots,
    corrections: corrections.accepted,
    cleaningRulesVersion: l.cleaningRulesVersion,
    fieldPaths: [] as string[],
  };

  checkReadiness(print, corrections, issue);
  return { print, evidence, diagnostics, issue };
}
export type RecipeContext = ReturnType<typeof startRecipeCheck>;
export type CheckedRecipeContext = RecipeContext & { detail: Record<string, unknown> };

function checkReadiness(
  print: Evidence,
  corrections: ReturnType<typeof vettedCorrections>,
  issue: Issue,
) {
  const { archive: a, lineage: l } = print,
    f = a.baseFacts;
  if (l.detached || !a.rawName.trim() || !a.yorenCode?.trim() || !a.commodityCode?.trim())
    issue("unverified_print_identity", "row.id/name/yoren_code/commodity_code");
  if (a.dataAvailability !== "ready_for_authoring" || a.availabilityBlockers.length)
    for (const path of a.availabilityBlockers.length
      ? a.availabilityBlockers
      : ["archive.dataAvailability"])
      issue("source_not_ready", path);

  checkFindings(a, corrections, issue);
  for (const id of corrections.blocked) issue("review_source_decision", id);
  for (const hit of a.ruleSignals) issue("unsupported_rule_signal", hit.id);
  if (a.grantedPowers.length || f.currentRoleClues.length)
    issue("unsupported_additional_role", "archive");
}
function checkFindings(
  a: Evidence["archive"],
  corrections: ReturnType<typeof vettedCorrections>,
  issue: Issue,
) {
  for (const finding of a.findings) {
    if (finding.severity === "display_only") continue;
    if (
      corrections.accepted.some((c) => c.outcome === "applied") &&
      finding.code === "missing_retreat_cost" &&
      finding.slotKey === null &&
      finding.fieldPath === "detail.retreatCost" &&
      a.resolvedFindingKeys.includes(finding.findingKey)
    )
      continue;
    issue(finding.code, finding.fieldPath);
  }
}
export function checkReference(ctx: RecipeContext, index: ReferenceIndex) {
  const { archive: a, raw } = ctx.print,
    { printId, baseFacts: f } = a;
  const {
    issue,
    evidence: { slots },
  } = ctx;
  // The import receipt may legitimately approve differences from the reference.
  // Even in that batch we cannot use a surviving member as a whole-card recipe.
  const expected = index.lookup(printId);
  if (
    !expected ||
    expected.name !== a.rawName ||
    expected.category !== raw.card_type ||
    expected.mark !== f.regulationMarkText
  )
    issue("unverified_reference_identity", "09.printIndex");
  if (
    !expected ||
    expected.members.length !== slots.length ||
    expected.members.some((id, i) => id !== slots[i]?.memberId)
  )
    issue("unverified_reference_slot_sequence", "09.printIndex.members");
  if (expected?.signals.length) issue("reference_has_rule_signal", "09.printIndex.signals");
}
function checkFields(
  detail: Record<string, unknown>,
  list: Record<string, unknown>,
  category: "energy" | "pokemon",
  issue: Issue,
) {
  const fields = category === "energy" ? energyFields : monFields;
  for (const k of Object.keys(detail).sort())
    if (!metadata.has(k) && !fields.includes(k)) issue("unsupported_field", "detail." + k);
  for (const k of Object.keys(list).sort())
    if (
      !listMetadata.has(k) &&
      !(category === "energy" && k === "energyType" && list[k] === detail[k])
    )
      issue("unsupported_list_field", "list." + k);
  if ("ruleText" in detail) issue("unreviewed_rule_text", "detail.ruleText");
  if ("featureFlag" in detail && detail.featureFlag !== "0" && detail.featureFlag !== "2")
    issue("unsupported_feature_flag", "detail.featureFlag");
  for (const k of [
    "cardFeatureItemList",
    "skills",
    ...(category === "energy" ? ["abilityItemList"] : []),
  ])
    if (k in detail && !(Array.isArray(detail[k]) && detail[k].length === 0))
      issue("unsupported_additional_slot", "detail." + k);
}
function checkSlots(ctx: RecipeContext) {
  const {
    archive: { rawSlots, printId },
  } = ctx.print;
  const {
    issue,
    evidence: { slots },
  } = ctx;
  if (
    slots.length !== rawSlots.length ||
    !slots.length ||
    new Set(slots.map((s) => s.slotKey)).size !== slots.length ||
    rawSlots.some(
      (s, i) =>
        s.printId !== printId ||
        s.slotKey !== slots[i]?.slotKey ||
        s.originalOrder !== i + 1 ||
        s.originalOrder !== slots[i]?.originalOrder ||
        s.sourceFieldPath !== slots[i]?.sourceFieldPath,
    )
  )
    issue("incomplete_slot_inventory", "archive.rawSlots");
  for (const s of slots) if (!s.memberId) issue("unverified_slot_member", s.slotKey);
}
export function checkSourceObjects(
  ctx: RecipeContext,
  category: "energy" | "pokemon",
): CheckedRecipeContext | undefined {
  const { raw } = ctx.print,
    { issue, evidence } = ctx;
  const detail: unknown = raw.detail_json === null ? null : JSON.parse(raw.detail_json);
  const list: unknown = JSON.parse(raw.list_json);
  if (!record(detail) || !record(list)) {
    issue("missing_source_object", "02");
    return;
  }

  checkFields(detail, list, category, issue);
  checkSlots(ctx);
  evidence.fieldPaths.push(
    "row.name",
    "detail.cardType",
    "detail.ruleText",
    "detail.featureFlag",
    "detail.abilityItemList",
    "detail.cardFeatureItemList",
    "detail.skills",
  );

  return { ...ctx, detail };
}

function weaknessOf(
  f: Evidence["archive"]["baseFacts"],
  detail: Record<string, unknown>,
  issue: Issue,
): Mon["weakness"] {
  let weakness: Mon["weakness"] = null;
  if ("weaknessType" in detail || "weaknessFormula" in detail) {
    const attr = energyCode(f.weaknessType);
    if (f.weaknessPairStatus !== "complete" || !attr || f.weaknessFormula !== "×2")
      issue("unsupported_weakness", "detail.weaknessFormula");
    else weakness = { attribute: attr, factor: 2 };
  }

  return weakness;
}
function resistanceOf(
  f: Evidence["archive"]["baseFacts"],
  detail: Record<string, unknown>,
  issue: Issue,
): Mon["resistance"] {
  let resistance: Mon["resistance"] = null;
  if ("resistanceType" in detail || "resistanceFormula" in detail) {
    const attr = energyCode(f.resistanceType);
    if (
      f.resistancePairStatus !== "complete" ||
      !attr ||
      (f.resistanceFormula !== "-20" && f.resistanceFormula !== "-30")
    )
      issue("unsupported_resistance", "detail.resistanceFormula");
    else resistance = { attribute: attr, amount: -Number(f.resistanceFormula) };
  }

  return resistance;
}
export function monBase(ctx: CheckedRecipeContext) {
  const {
      archive: { baseFacts: f },
    } = ctx.print,
    { detail, evidence, issue } = ctx;
  evidence.fieldPaths.push(
    "detail.evolveText",
    "detail.hp",
    "detail.attribute",
    "detail.retreatCost",
    "detail.weaknessType",
    "detail.weaknessFormula",
    "detail.resistanceType",
    "detail.resistanceFormula",
  );
  const hp = f.hp,
    retreat = f.retreatCost,
    attribute = f.attributeCode;
  if (f.evolveText !== "基础") issue("unsupported_stage", "detail.evolveText");
  if (!between(hp, 1, 1000)) issue("invalid_hp", "detail.hp");
  if (!between(retreat, 0, 10000)) issue("invalid_retreat", "detail.retreatCost");
  if (attribute === null || f.attributeSource !== "raw")
    issue("unverified_attribute", "detail.attribute");

  const weakness = weaknessOf(f, detail, issue),
    resistance = resistanceOf(f, detail, issue);
  if (hp === null || retreat === null || attribute === null) return;
  return {
    category: "pokemon" as const,
    basic: true as const,
    stage: "basic" as const,
    hp,
    attribute,
    retreat,
    weakness,
    resistance,
  };
}
type RawSlot = Evidence["archive"]["rawSlots"][number];
function checkAttackFields(row: Record<string, unknown>, s: RawSlot, issue: Issue) {
  for (const key of Object.keys(row))
    if (!["abilityName", "abilityText", "abilityCost", "abilityDamage"].includes(key))
      issue("unsupported_attack_field", s.sourceFieldPath + "." + key);
  if (
    row.abilityName !== s.rawName ||
    row.abilityText !== s.sentinelRaw ||
    row.abilityDamage !== s.damage?.raw ||
    !isDeepStrictEqual(parseAttackCost(row, "abilityCost"), s.cost)
  )
    issue("inconsistent_attack_fields", s.sourceFieldPath);
}
function checkAttack(row: unknown, s: RawSlot, issue: Issue) {
  if (!record(row)) {
    issue("missing_attack_object", s.sourceFieldPath);
    return;
  }

  checkAttackFields(row, s, issue);
  if (s.kind !== "D" || s.disposition || s.textlessSubtype !== "numeric_with_cost") {
    issue("unsupported_attack", s.sourceFieldPath);
    return;
  }
  if (!s.rawName?.trim() || isWholeFieldSentinel(s.rawName) || !isWholeFieldSentinel(s.sentinelRaw))
    issue("unverified_textless_slot", s.sourceFieldPath + ".abilityText");
  if (!s.cost?.parseComplete || !s.cost.knownCodes.length) {
    issue("unverified_attack_cost", s.sourceFieldPath + ".abilityCost");
    return;
  }
  if (s.damage?.kind !== "number" || !between(s.damage.baseValue, 1, 10000)) {
    issue("not_fixed_damage", s.sourceFieldPath + ".abilityDamage");
    return;
  }
  return { sourceSlot: s.slotKey, cost: [...s.cost.knownCodes], damage: s.damage.baseValue };
}
export function textlessAttacks(ctx: CheckedRecipeContext) {
  const {
      archive: { rawSlots },
    } = ctx.print,
    { detail, issue } = ctx;
  if (!Array.isArray(detail.abilityItemList) || detail.abilityItemList.length !== rawSlots.length)
    issue("incomplete_attack_inventory", "detail.abilityItemList");
  const attackRows: unknown[] = Array.isArray(detail.abilityItemList) ? detail.abilityItemList : [];

  return rawSlots.flatMap((s, i) => checkAttack(attackRows[i], s, issue) ?? []);
}
