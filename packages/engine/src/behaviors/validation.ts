import {
  scriptId,
  scriptParams,
  type ScriptRef,
  type AbilitySlotDefinition,
  type CardDefinition,
  type MatchContentBundle,
} from "../domain/content.js";
import { readView } from "./view.js";
import type { ScriptParams, CardScriptSet } from "./types.js";
import { EMPTY_SCRIPT_SET } from "./registry.js";

export interface ScriptRequirement {
  id: string;
  requiresEffectExecute: boolean;
}

/** Traverse the whole effect subtree (including all current and future nested effect lists).
 * Other effect data, such as predicates and expressions, contains no behavior nodes. */
function visitEffects(value: unknown, visit: (ref: ScriptRef) => void) {
  if (!value || typeof value !== "object") return;
  if ("kind" in value && value.kind === "behavior" && "id" in value && typeof value.id === "string")
    return visit(value as { id: string; params?: ScriptParams });
  for (const child of Object.values(value)) visitEffects(child, visit);
}

export function isSelfKnockoutAbility(slot: AbilitySlotDefinition, scripts = EMPTY_SCRIPT_SET) {
  const selfKO = (ref: ScriptRef) => scripts.get(scriptId(ref))?.tactic === "self_knockout";
  let found = !!slot.script && selfKO(slot.script);
  visitEffects(slot.activation?.effect, (ref) => {
    found ||= selfKO(ref);
  });
  return found;
}

export function collectDefinitionScripts(
  def: CardDefinition,
  scripts?: CardScriptSet,
): {
  requirements: ScriptRequirement[];
  errors: string[];
} {
  const requirements = new Map<string, boolean>();
  const errors: string[] = [];
  function add(ref: ScriptRef, usage: "effect" | "card" | "slot" = "slot") {
    const id = scriptId(ref),
      params = scriptParams(ref);
    const script = scripts?.get(id);
    const execute =
      usage === "effect" ||
      !!(usage === "card" && (script?.onHostKnockout || script?.onHostTurnEnd));
    requirements.set(id, execute || requirements.get(id) === true);
    if (
      (usage === "effect" || params !== undefined) &&
      script?.validateParams &&
      !script.validateParams(readView(params))
    )
      errors.push("invalid script parameters: " + id + " (definition " + def.definitionId + ")");
  }
  const effects = (nodes: unknown) => visitEffects(nodes, (ref) => add(ref, "effect"));

  function ability(slot: AbilitySlotDefinition) {
    if (slot.script !== undefined) add(slot.script);
    if ("rule" in slot || "mechanic" in slot || "behavior" in slot)
      errors.push("unknown ability rule: " + String("rule" in slot ? slot.rule : slot.id));
    effects(slot.activation?.effect);
  }

  function scan(card: CardDefinition) {
    if (card.script !== undefined) add(card.script, "card");
    if (card.grant) ability(card.grant);
    effects(card.onActiveAttackDamage);
    effects(card.energyProfile?.onHandAttach?.effect);
    if (card.category === "pokemon") card.abilities.forEach(ability);
    if (card.category === "trainer") effects(card.effect);
    const attacks = [
      ...(card.category === "pokemon" ? card.attacks : []),
      ...(card.grantedAttacks ?? []),
    ];
    for (const attack of attacks) {
      if (attack.script !== undefined) add(attack.script);
      effects(attack.preDamageEffect);
      effects(attack.a5Effect);
      effects(attack.extraEnergyEffect?.effect);
    }
    if (card.asPokemon) scan(card.asPokemon);
  }

  scan(def);
  return {
    requirements: [...requirements.keys()].sort().map((id) => ({
      id,
      requiresEffectExecute: requirements.get(id)!,
    })),
    errors,
  };
}

export function findScriptResolutionErrors(
  content: MatchContentBundle,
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
    for (const requirement of requirements) {
      const b = behaviors.get(requirement.id);
      if (!b)
        errors.push(
          `unregistered card behavior: ${requirement.id} (definition ${def.definitionId})`,
        );
      else if (requirement.requiresEffectExecute && typeof b.effectExecute !== "function")
        errors.push(
          `missing effectExecute for card behavior: ${requirement.id} (definition ${def.definitionId})`,
        );
    }
  }
  return errors;
}
