import { isWholeFieldSentinel, parseAttackCost } from "@open-poke-dojo/card-import";
import { isDeepStrictEqual } from "node:util";
import type { CheckedRecipeContext } from "./recipe-checks.js";
import { parseTemplate, type AttackTemplate } from "./recipe-attack-templates.js";
import type { AttackSlotDefinition } from "@open-poke-dojo/engine";

export type RecipeAttack = Pick<AttackSlotDefinition, "cost" | "damage"> & {
  sourceSlot: string;
  template?: AttackTemplate;
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const between = (n: number | null, min: number, max: number): n is number =>
  n !== null && Number.isSafeInteger(n) && n >= min && n <= max;
type RawSlot = CheckedRecipeContext["print"]["archive"]["rawSlots"][number];
type Issue = CheckedRecipeContext["issue"];
function checkAttackFields(row: Record<string, unknown>, s: RawSlot, issue: Issue) {
  for (const key of Object.keys(row))
    if (!["abilityName", "abilityText", "abilityCost", "abilityDamage"].includes(key))
      issue("unsupported_attack_field", s.sourceFieldPath + "." + key);
  if (
    row.abilityName !== s.rawName ||
    row.abilityText !== s.rawText ||
    row.abilityDamage !== s.damage?.raw ||
    !isDeepStrictEqual(parseAttackCost(row, "abilityCost"), s.cost)
  )
    issue("inconsistent_attack_fields", s.sourceFieldPath);
}
function textless(s: RawSlot, issue: Issue) {
  if (s.kind !== "D" || s.disposition || s.textlessSubtype !== "numeric_with_cost") {
    issue("unsupported_attack", s.sourceFieldPath);
    return;
  }
  if (!s.rawName?.trim() || isWholeFieldSentinel(s.rawName) || !isWholeFieldSentinel(s.sentinelRaw))
    issue("unverified_textless_slot", s.sourceFieldPath + ".abilityText");
  if (s.damage?.kind !== "number" || !between(s.damage.baseValue, 1, 10000)) {
    issue("not_fixed_damage", s.sourceFieldPath + ".abilityDamage");
    return;
  }
  return { damage: s.damage.baseValue };
}

function effect(s: RawSlot, ctx: CheckedRecipeContext) {
  const member = ctx.evidence.slots[s.originalOrder - 1]?.memberId;
  const direct = member && ctx.index.attackTemplate(member);
  const template = direct && s.rawText && parseTemplate(direct, s.rawText);
  if (!template || s.disposition || !s.rawName?.trim() || isWholeFieldSentinel(s.rawName)) {
    ctx.issue("unsupported_attack_template", s.sourceFieldPath + ".abilityText");
    return;
  }
  // Missing, null, blank, "+", "×" and mixed damage are not explicit zero.
  const d = s.damage;
  if (d?.kind === "sentinel" && d.missingness === "sentinel" && d.raw === "none")
    return { damage: 0, template };
  if (d?.kind === "number" && between(d.baseValue, 1, 10000))
    return { damage: d.baseValue, template };
  ctx.issue("not_fixed_damage", s.sourceFieldPath + ".abilityDamage");
  return;
}

function checkedSlot(
  row: unknown,
  s: RawSlot,
  ctx: CheckedRecipeContext,
): RecipeAttack | undefined {
  const { issue } = ctx;
  if (!record(row)) {
    issue("missing_attack_object", s.sourceFieldPath);
    return;
  }
  checkAttackFields(row, s, issue);
  if (!s.cost?.parseComplete || !s.cost.knownCodes.length) {
    issue("unverified_attack_cost", s.sourceFieldPath + ".abilityCost");
    return;
  }
  const attack = s.kind === "E" ? effect(s, ctx) : textless(s, issue);
  if (!attack) return;
  return { sourceSlot: s.slotKey, cost: [...s.cost.knownCodes], ...attack };
}

export function checkedAttacks(ctx: CheckedRecipeContext) {
  const {
    archive: { rawSlots },
  } = ctx.print;
  const rows: unknown[] = Array.isArray(ctx.detail.abilityItemList)
    ? ctx.detail.abilityItemList
    : [];
  if (!Array.isArray(ctx.detail.abilityItemList) || rows.length !== rawSlots.length)
    ctx.issue("incomplete_attack_inventory", "detail.abilityItemList");
  return rawSlots.flatMap((s, i) => checkedSlot(rows[i], s, ctx) ?? []);
}
