import type {
  AbilitySlotDefinition,
  CardDefinition,
  MatchContentBundle,
} from "../domain/content.js";
import { ABILITY_RULES } from "../domain/constants.js";
import type { CardBehaviorSet } from "./types.js";
import { BUILTIN_BEHAVIORS, currentBehaviorSet } from "./registry.js";

export interface BehaviorRequirement {
  id: string;
  requiresEffectExecute: boolean;
}

const legacyBehaviorIds = new Set(BUILTIN_BEHAVIORS.map((b) => b.id));
const knownRules: ReadonlySet<string> = new Set(ABILITY_RULES);

/** Traverse the whole effect subtree (including all current and future nested effect lists).
 * Other effect data, such as predicates and expressions, contains no behavior nodes. */
function visitEffects(value: unknown, requireEffect: (id: string) => void) {
  if (!value || typeof value !== "object") return;
  if ("kind" in value && value.kind === "behavior" && "id" in value && typeof value.id === "string")
    requireEffect(value.id);
  for (const child of Object.values(value)) visitEffects(child, requireEffect);
}

export function collectDefinitionBehaviors(def: CardDefinition): {
  requirements: BehaviorRequirement[];
  errors: string[];
} {
  const requirements = new Map<string, boolean>();
  const errors: string[] = [];
  const add = (id: string, execute = false) =>
    requirements.set(id, execute || requirements.get(id) === true);
  const effects = (nodes: unknown) => visitEffects(nodes, (id) => add(id, true));

  function ability(slot: AbilitySlotDefinition) {
    if (slot.behavior !== undefined) add(slot.behavior);
    if (slot.rule !== undefined) {
      if (!knownRules.has(slot.rule))
        errors.push(
          `unknown ability rule: ${slot.rule} (definition ${def.definitionId}, slot ${slot.id})`,
        );
      else if (legacyBehaviorIds.has(slot.rule)) add(slot.rule);
    }
    effects(slot.activation?.effect);
  }

  function scan(card: CardDefinition) {
    if (card.grant) ability(card.grant);
    effects(card.onActiveAttackDamage);
    if (card.category === "pokemon") card.abilities.forEach(ability);
    if (card.category === "trainer") effects(card.effect);
    const attacks = [
      ...(card.category === "pokemon" ? card.attacks : []),
      ...(card.grantedAttacks ?? []),
    ];
    for (const attack of attacks) {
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

export function findBehaviorResolutionErrors(
  content: MatchContentBundle,
  printIds?: readonly number[],
  behaviors: CardBehaviorSet = currentBehaviorSet(),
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
    const { requirements, errors: invalidRules } = collectDefinitionBehaviors(def);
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
