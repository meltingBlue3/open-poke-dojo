import { scriptId, scriptParams, type ScriptRef } from "../domain/content.js";
import type * as Content from "../domain/content.js";
import { readView } from "./view.js";
import type { ScriptParams, CardScriptSet } from "./types.js";
import { type ActiveModifier, validTimedModifier } from "../modifiers/active.js";
import { EMPTY_SCRIPT_SET } from "./registry.js";

export interface ScriptRequirement {
  id: string;
  requiresEffectExecute: boolean;
}

/** Traverse the whole effect subtree (including all current and future nested effect lists).
 * Other effect data, such as predicates and expressions, contains no behavior nodes. */
function visitEffects(value: unknown, visit: (ref: ScriptRef) => void, errors?: string[]) {
  if (!value || typeof value !== "object") return;
  if ("kind" in value && value.kind === "behavior" && "id" in value && typeof value.id === "string")
    return visit(value as { id: string; params?: ScriptParams });
  if (
    "kind" in value &&
    value.kind === "modifier" &&
    (!("modifier" in value) ||
      !value.modifier ||
      !validTimedModifier(value.modifier as ActiveModifier))
  )
    errors?.push("invalid timed modifier");
  for (const child of Object.values(value)) visitEffects(child, visit, errors);
}

export function isSelfKnockoutAbility(
  slot: Content.AbilitySlotDefinition,
  scripts = EMPTY_SCRIPT_SET,
) {
  const selfKO = (ref: ScriptRef) => scripts.get(scriptId(ref))?.tactic === "self_knockout";
  let found = !!slot.script && selfKO(slot.script);
  visitEffects(slot.activation?.effect, (ref) => {
    found ||= selfKO(ref);
  });
  return found;
}

export function collectDefinitionScripts(def: Content.CardDefinition, scripts?: CardScriptSet) {
  const requirements = new Map<string, boolean>();
  const errors: string[] = [];
  function add(ref: ScriptRef, usage: "effect" | "card" | "ability" | "slot" = "slot") {
    const id = scriptId(ref),
      params = scriptParams(ref);
    const script = scripts?.get(id);
    const execute =
      usage === "effect" ||
      !!script?.onKnockoutEnergy ||
      !!(usage === "card" && script?.onHostKnockout) ||
      !!((usage === "card" || usage === "ability") && script?.onHostTurnEnd);
    requirements.set(id, execute || requirements.get(id) === true);
    if (script?.validateParams && !script.validateParams(readView(params)))
      errors.push("invalid script parameters: " + id + " (definition " + def.definitionId + ")");
  }
  const effects = (nodes: unknown) => visitEffects(nodes, (ref) => add(ref, "effect"), errors);

  function ability(slot: Content.AbilitySlotDefinition) {
    if (slot.script !== undefined) {
      add(slot.script, "ability");
      const id = scriptId(slot.script);
      if (id.includes(":") && scripts?.get(id)?.borrowAttacks)
        errors.push("invalid borrowed attack namespace: " + id);
    }
    if ("rule" in slot || "mechanic" in slot || "behavior" in slot)
      errors.push("unknown ability rule: " + String("rule" in slot ? slot.rule : slot.id));
    effects(slot.activation?.effect);
  }

  function scanAttack(attack: Content.AttackSlotDefinition) {
    const copy = attack.copy;
    if (copy?.from === "bench" && !copy.trait && !copy.predicate)
      errors.push("missing bench copy filter: " + attack.id);
    if (attack.script !== undefined) add(attack.script);
    if (
      (attack.copy ||
        attack.a5Effect?.length ||
        attack.preDamageEffect?.length ||
        attack.damage !== 0) &&
      scripts?.get(scriptId(attack.script) ?? "")?.copyDiscardedTop
    )
      errors.push("ambiguous attack copy: " + attack.id);
    effects(attack.preDamageEffect);
    effects(attack.a5Effect);
    effects(attack.extraEnergyEffect?.effect);
  }
  function scan(card: Content.CardDefinition) {
    if (card.script !== undefined) add(card.script, "card");
    if (card.grant) ability(card.grant);
    effects(card.onActiveAttackDamage);
    effects(card.energyProfile?.onHandAttach?.effect);
    if (card.category === "pokemon") card.abilities.forEach(ability);
    if (card.category === "trainer") effects(card.effect);
    const moves = card.category === "pokemon" ? card.attacks : [];
    for (const attack of [...moves, ...(card.grantedAttacks ?? [])]) {
      scanAttack(attack);
    }
    if (card.asPokemon) scan(card.asPokemon);
  }

  scan(def);
  return {
    requirements: [...requirements.keys()]
      .sort()
      .map((id): ScriptRequirement => ({ id, requiresEffectExecute: requirements.get(id)! })),
    errors,
  };
}

export function findScriptResolutionErrors(
  content: Content.MatchContentBundle,
  printIds?: readonly number[],
  behaviors: CardScriptSet = EMPTY_SCRIPT_SET,
): string[] {
  const ids = printIds
    ? [...new Set(printIds.map((id) => content.prints[id]?.gameplayId))].filter(
        (id) => id !== undefined,
      )
    : Object.keys(content.definitions);
  const errors: string[] = [];
  for (const id of ids.sort()) {
    const def = content.definitions[id];
    // Missing print/definition identities are handled by the independent deck/catalog checks.
    if (!def) continue;
    const { requirements, errors: invalidRules } = collectDefinitionScripts(def, behaviors);
    errors.push(...invalidRules);
    for (const { id, requiresEffectExecute } of requirements) {
      const script = behaviors.get(id);
      const label = id + " (definition " + def.definitionId + ")";
      if (!script) errors.push("unregistered card behavior: " + label);
      else if (requiresEffectExecute && typeof script.effectExecute !== "function")
        errors.push("missing effectExecute for card behavior: " + label);
    }
  }
  return errors;
}
