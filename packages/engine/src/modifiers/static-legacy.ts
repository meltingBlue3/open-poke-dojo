import type { AbilitySlotDefinition, CardDefinition, RuleTag } from "../domain/content.js";
import type { CardPredicate } from "../domain/predicate.js";
import type { StaticModifierSpec } from "./static.js";

const trait = (value: RuleTag): CardPredicate => ({ kind: "hasTrait", value });
const traits = (tags: RuleTag[]): CardPredicate => ({ kind: "any", predicates: tags.map(trait) });
const v = (): CardPredicate => traits(["V", "VSTAR", "VMAX", "V-UNION"]);

// Compile only query-time fields. hpBonus/damageOut remain persisted L0 modifiers.
export function compileLegacyAbilityModifiers(a: AbilitySlotDefinition): StaticModifierSpec[] {
  const specs: StaticModifierSpec[] = [];
  if (a.damageAura)
    specs.push({
      kind: "damage_out",
      amount: a.damageAura.amount,
      scope: "own_board",
      attacker: { kind: "attribute", value: a.damageAura.attribute },
      opponentActiveOnly: true,
    });
  const r = a.damageReduction;
  if (r)
    specs.push(
      "selfOnly" in r
        ? { kind: "damage_in", delta: -r.amount, scope: "self", opponentAttackOnly: false }
        : {
            kind: "damage_in",
            delta: -r.amount,
            scope: "own_board",
            defender: trait(r.trait),
            opponentAttackOnly: true,
            ...(r.nonStacking === undefined ? {} : { nonStacking: r.nonStacking }),
          },
    );
  if (a.rule === "free_basic_retreat")
    specs.push({
      kind: "retreat_free",
      scope: "own_board",
      target: { kind: "basic", value: true },
    });
  if (a.waiveAttackCost)
    specs.push({
      kind: "waive_attack_cost",
      scope: "self",
      minLostZone: a.waiveAttackCost.minLostZone,
    });
  if (a.reduceColorlessByOpponentPrizes !== undefined)
    specs.push({
      kind: "reduce_colorless_cost",
      scope: "self",
      attackId: a.reduceColorlessByOpponentPrizes,
      by: "opponent_taken_prizes",
    });
  if (a.reduceColorlessByOpponentV)
    specs.push({
      kind: "reduce_colorless_cost",
      scope: "self",
      by: "opponent_board_matching",
      match: v(),
    });
  if (a.removeWeaknessForAttribute !== undefined)
    specs.push({
      kind: "remove_weakness",
      scope: "both_boards",
      target: { kind: "attribute", value: a.removeWeaknessForAttribute },
      blockedByAbilityProtection: true,
    });
  const w = a.weaknessOverride;
  if (w)
    specs.push({
      kind: "override_weakness",
      scope: "opponent_board",
      target: { kind: "attribute", value: w.targetAttribute },
      attribute: w.attribute,
      factor: w.factor,
      blockedByAbilityProtection: true,
    });
  if (a.mechanic === "expand_tools") specs.push({ kind: "tool_limit", scope: "self", limit: 4 });
  return specs;
}

export function compileLegacyToolModifiers(d: CardDefinition): StaticModifierSpec[] {
  const specs: StaticModifierSpec[] = [];
  if (d.retreatReduction !== undefined)
    specs.push({ kind: "retreat_delta", scope: "self", delta: -d.retreatReduction });
  if (d.damageToActiveV !== undefined)
    specs.push({
      kind: "damage_out",
      scope: "self",
      amount: d.damageToActiveV,
      defender: v(),
      opponentActiveOnly: true,
    });
  if (d.damageToActiveTraits)
    specs.push({
      kind: "damage_out",
      scope: "self",
      amount: d.damageToActiveTraits.amount,
      defender: traits(d.damageToActiveTraits.traits),
      opponentActiveOnly: true,
    });
  return specs;
}

export function compileLegacyStadiumModifiers(d: CardDefinition): StaticModifierSpec[] {
  switch (d.stadiumRule) {
    case "shrink":
      return [{ kind: "bench_limit", scope: "both_boards", limit: 4 }];
    case "expand":
      return [
        {
          kind: "bench_limit",
          scope: "both_boards",
          limit: 8,
          requiresOwnBoardMatch: trait("tera"),
        },
      ];
    default:
      return [];
  }
}
