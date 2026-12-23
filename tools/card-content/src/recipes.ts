import { fileURLToPath } from "node:url";
import {
  BASIC_ENERGY_ATTRIBUTE_BY_NAME,
  isWholeFieldSentinel,
  parseAttackCost,
  readReviewedPrintIndex,
  type ConfirmedSource,
} from "@open-poke-dojo/card-import";
import type {
  AttackSlotDefinition,
  CardDefinition,
  EnergyAttributeCode,
} from "@open-poke-dojo/engine";
import { isDeepStrictEqual } from "node:util";
import { vettedCorrections } from "./recipe-corrections.js";
import { selectPrintIds } from "./inventory.js";

type Mon = Extract<CardDefinition, { category: "pokemon" }>;
type Energy = Extract<CardDefinition, { category: "energy" }>;
type Recipe =
  | { family: "basic_energy"; parameters: Pick<Energy, "category" | "basic" | "provides"> }
  | {
      family: "textless_fixed_damage";
      parameters: Pick<
        Mon,
        "category" | "basic" | "stage" | "hp" | "attribute" | "retreat" | "weakness" | "resistance"
      > & {
        attacks: (Pick<AttackSlotDefinition, "cost" | "damage"> & { sourceSlot: string })[];
      };
    };
type Evidence = ReturnType<ConfirmedSource["readPrint"]>;
type Diagnostic = { code: string; path: string };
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

type ReferenceIndex = ReturnType<typeof readReviewedPrintIndex>;
let reference: ReferenceIndex | undefined;

function extract(source: ConfirmedSource, print: Evidence, index: ReferenceIndex) {
  const { archive: a, lineage: l, raw } = print;
  const corrections = vettedCorrections(source, print);
  const { printId, baseFacts: f, rawSlots } = a;
  const diagnostics: Diagnostic[] = [];
  const issue = (code: string, path: string) => diagnostics.push({ code, path });
  const slots = l.slots.map(({ slotKey, sourceFieldPath, originalOrder, memberId }) => ({
    slotKey,
    sourceFieldPath,
    originalOrder,
    memberId,
  }));
  const evidence = {
    printId,
    slots,
    corrections: corrections.accepted,
    cleaningRulesVersion: l.cleaningRulesVersion,
    fieldPaths: [] as string[],
  };
  function result(recipe?: Recipe) {
    return recipe && !diagnostics.length
      ? { status: "candidate" as const, evidence, recipe }
      : { status: "needs_review" as const, evidence, diagnostics };
  }

  if (l.detached || !a.rawName.trim() || !a.yorenCode?.trim() || !a.commodityCode?.trim())
    issue("unverified_print_identity", "row.id/name/yoren_code/commodity_code");
  if (a.dataAvailability !== "ready_for_authoring" || a.availabilityBlockers.length)
    for (const path of a.availabilityBlockers.length
      ? a.availabilityBlockers
      : ["archive.dataAvailability"])
      issue("source_not_ready", path);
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
  for (const id of corrections.blocked) issue("review_source_decision", id);
  for (const hit of a.ruleSignals) issue("unsupported_rule_signal", hit.id);
  if (a.grantedPowers.length || f.currentRoleClues.length)
    issue("unsupported_additional_role", "archive");
  const category = f.printedCategory;
  if (category !== "energy" && category !== "pokemon")
    issue("unsupported_category", "detail.cardType");
  if (diagnostics.length) return result();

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

  const detail: unknown = raw.detail_json === null ? null : JSON.parse(raw.detail_json);
  const list: unknown = JSON.parse(raw.list_json);
  if (!record(detail) || !record(list)) {
    issue("missing_source_object", "02");
    return result();
  }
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
  evidence.fieldPaths.push(
    "row.name",
    "detail.cardType",
    "detail.ruleText",
    "detail.featureFlag",
    "detail.abilityItemList",
    "detail.cardFeatureItemList",
    "detail.skills",
  );

  if (category === "energy") {
    evidence.fieldPaths.push(
      "detail.energyType",
      "detail.energyTypeText",
      "detail.attribute",
      "archive.baseFacts.attributeSource",
    );
    if (
      detail.energyType !== "1" ||
      detail.energyTypeText !== "基本能量" ||
      rawSlots.length !== 1 ||
      rawSlots[0]?.kind !== "B"
    )
      issue("not_plain_basic_energy", "detail.energyType");
    const attr = f.attributeCode;
    if (
      attr === null ||
      !Object.hasOwn(BASIC_ENERGY_ATTRIBUTE_BY_NAME, a.rawName) ||
      BASIC_ENERGY_ATTRIBUTE_BY_NAME[a.rawName] !== attr ||
      (f.attributeSource !== "raw" && f.attributeSource !== "basic_energy_name_map")
    ) {
      issue("unverified_basic_energy_attribute", "detail.attribute");
      return result();
    }
    return result({
      family: "basic_energy",
      parameters: { category: "energy", basic: true, provides: [attr] },
    });
  }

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
  let weakness: Mon["weakness"] = null,
    resistance: Mon["resistance"] = null;
  if ("weaknessType" in detail || "weaknessFormula" in detail) {
    const attr = energyCode(f.weaknessType);
    if (f.weaknessPairStatus !== "complete" || !attr || f.weaknessFormula !== "×2")
      issue("unsupported_weakness", "detail.weaknessFormula");
    else weakness = { attribute: attr, factor: 2 };
  }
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
  if (!Array.isArray(detail.abilityItemList) || detail.abilityItemList.length !== rawSlots.length)
    issue("incomplete_attack_inventory", "detail.abilityItemList");
  const attackRows: unknown[] = Array.isArray(detail.abilityItemList) ? detail.abilityItemList : [];
  const attacks = rawSlots.flatMap((s, i) => {
    const row = attackRows[i];
    if (!record(row)) {
      issue("missing_attack_object", s.sourceFieldPath);
      return [];
    }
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
    if (s.kind !== "D" || s.disposition || s.textlessSubtype !== "numeric_with_cost") {
      issue("unsupported_attack", s.sourceFieldPath);
      return [];
    }
    if (
      !s.rawName?.trim() ||
      isWholeFieldSentinel(s.rawName) ||
      !isWholeFieldSentinel(s.sentinelRaw)
    )
      issue("unverified_textless_slot", s.sourceFieldPath + ".abilityText");
    if (!s.cost?.parseComplete || !s.cost.knownCodes.length) {
      issue("unverified_attack_cost", s.sourceFieldPath + ".abilityCost");
      return [];
    }
    if (s.damage?.kind !== "number" || !between(s.damage.baseValue, 1, 10000)) {
      issue("not_fixed_damage", s.sourceFieldPath + ".abilityDamage");
      return [];
    }
    return [{ sourceSlot: s.slotKey, cost: [...s.cost.knownCodes], damage: s.damage.baseValue }];
  });
  if (hp === null || retreat === null || attribute === null || diagnostics.length) return result();
  return result({
    family: "textless_fixed_damage",
    parameters: {
      category: "pokemon",
      basic: true,
      stage: "basic",
      hp,
      attribute,
      retreat,
      weakness,
      resistance,
      attacks,
    },
  });
}

export const maxRecipePrints = 128;
export function recipeReport(source: ConfirmedSource, requested: readonly number[]) {
  const { receipt: r } = source;
  if (
    r.scope.sourceSystem !== "wishlab-sqlite" ||
    r.scope.dataset !== "cards" ||
    r.scope.region !== "CN" ||
    r.scope.language !== "zh-CN"
  )
    throw Error("Unsupported source scope for CN recipes");
  if (requested.length > maxRecipePrints)
    throw Error("Select at most " + maxRecipePrints + " print IDs per review");
  const selected = selectPrintIds(source, requested);
  const index = (reference ??= readReviewedPrintIndex(
    fileURLToPath(
      new URL("../../../docs/specs/battle-rules/data/09-rule-coverage.json", import.meta.url),
    ),
  ));
  return {
    kind: "card_recipe_review",
    schemaVersion: 1,
    reviewOnly: true,
    pin: {
      confirmedBatchId: r.batchId,
      materialBatchId: r.materialBatchId,
      manifestSha256: r.manifestSha256,
      sourceSnapshotId: r.sourceSnapshotId,
    },
    reviewedMatrixSha256: index.digest,
    sourcePrintCount: source.printIds.length,
    selectedPrintCount: selected.length,
    prints: selected.map((id) => extract(source, source.readPrint(id), index)),
  };
}
