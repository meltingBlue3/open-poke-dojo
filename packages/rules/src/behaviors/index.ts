import { createBehaviorSet, type CardBehavior, type CardBehaviorSet } from "@open-poke-dojo/engine";
import { discardTopUpTo, searchSameNameAsDiscardPokemon } from "./deck.js";
import { healDiscardPsychicEnergy, shuffleSelfAndOpponentBench } from "./field.js";
import { inspectHandBottomTrainer, inspectHandParalyzeOnEnergy } from "./hand.js";
import { swapOpponentPrizeDeckTop } from "./prizes.js";

// New card-specific L5 implementations belong here, not in the engine's historical builtins.
const RULES_BEHAVIORS: readonly CardBehavior[] = [
  searchSameNameAsDiscardPokemon,
  discardTopUpTo,
  inspectHandParalyzeOnEnergy,
  healDiscardPsychicEnergy,
  shuffleSelfAndOpponentBench,
  inspectHandBottomTrainer,
  swapOpponentPrizeDeckTop,
];
export function createRulesBehaviorSet(extra: readonly CardBehavior[] = []): CardBehaviorSet {
  return createBehaviorSet([...RULES_BEHAVIORS, ...extra]);
}
export const DEFAULT_RULES_BEHAVIORS = createRulesBehaviorSet();
