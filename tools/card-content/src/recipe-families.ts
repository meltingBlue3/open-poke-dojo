import { BASIC_ENERGY_ATTRIBUTE_BY_NAME } from "@open-poke-dojo/card-import";
import type { CardDefinition } from "@open-poke-dojo/engine";
import { monBase, type CheckedRecipeContext, type RecipeContext } from "./recipe-checks.js";

import { checkedAttacks, type RecipeAttack } from "./recipe-attacks.js";

type Mon = Extract<CardDefinition, { category: "pokemon" }>;
type Energy = Extract<CardDefinition, { category: "energy" }>;
export type Recipe =
  | { family: "basic_energy"; parameters: Pick<Energy, "category" | "basic" | "provides"> }
  | {
      family: "textless_fixed_damage" | "simple_attack_effects";
      parameters: Pick<
        Mon,
        "category" | "basic" | "stage" | "hp" | "attribute" | "retreat" | "weakness" | "resistance"
      > & {
        attacks: RecipeAttack[];
      };
    };

export interface RecipeFamily {
  readonly id: Recipe["family"];
  readonly category: "energy" | "pokemon";
  /** More specific future families precede the category fallback. */
  matches?(ctx: RecipeContext): boolean;
  extract(ctx: CheckedRecipeContext): Recipe | undefined;
}

function basicEnergy(ctx: CheckedRecipeContext): Recipe | undefined {
  const { archive: a } = ctx.print,
    f = a.baseFacts,
    { rawSlots } = a;
  const { evidence, issue, detail } = ctx;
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
    return;
  }
  if (ctx.diagnostics.length) return;
  return {
    family: "basic_energy",
    parameters: { category: "energy", basic: true, provides: [attr] },
  };
}
function pokemon(ctx: CheckedRecipeContext): Recipe | undefined {
  const parameters = monBase(ctx);
  const attacks = checkedAttacks(ctx);
  if (!parameters || ctx.diagnostics.length) return;
  return {
    family: attacks.some((a) => a.template) ? "simple_attack_effects" : "textless_fixed_damage",
    parameters: { ...parameters, attacks },
  };
}

const families: readonly RecipeFamily[] = Object.freeze([
  Object.freeze({ id: "basic_energy", category: "energy", extract: basicEnergy }),
  Object.freeze({
    id: "simple_attack_effects",
    category: "pokemon",
    matches: (ctx: RecipeContext) => ctx.print.archive.rawSlots.some((s) => s.kind === "E"),
    extract: pokemon,
  }),
  Object.freeze({ id: "textless_fixed_damage", category: "pokemon", extract: pokemon }),
]);
export function listRecipeFamilies(): readonly RecipeFamily[] {
  return families;
}

export function matchRecipeFamily(
  category: string | null,
  ctx: RecipeContext,
): RecipeFamily | undefined {
  const family = families.find((f) => f.category === category && (f.matches?.(ctx) ?? true));
  if (!family) ctx.issue("unsupported_category", "detail.cardType");
  return family;
}
