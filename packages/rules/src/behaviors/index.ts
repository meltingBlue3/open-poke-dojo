import { createBehaviorSet, type CardBehavior, type CardBehaviorSet } from "@open-poke-dojo/engine";

// New card-specific L5 implementations belong here, not in the engine's historical builtins.
const RULES_BEHAVIORS: readonly CardBehavior[] = [];
export function createRulesBehaviorSet(extra: readonly CardBehavior[] = []): CardBehaviorSet {
  return createBehaviorSet([...RULES_BEHAVIORS, ...extra]);
}
export const DEFAULT_RULES_BEHAVIORS = createRulesBehaviorSet();
