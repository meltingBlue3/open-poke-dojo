import { attacksAndReturns } from "./attacks-and-returns.js";
import { locks } from "./attack-cost-and-locks.js";
import { evolution } from "./evolution-and-borrowing.js";
import { standardAxisScripts } from "./std-m721a-axis.js";
import { standardM721bScripts } from "./std-m721b-meta.js";
import { distributeFutureEnergy } from "./attachment-distribution.js";
import { deckSelectionActionScripts } from "./deck-selection-actions.js";
import {
  switchTransferSourceEnergy,
  transferSwitchedSourceEnergy,
} from "./attachment-switch-actions.js";
import { clearRivalToolsSpecialStadium } from "./board-clear-attachments.js";
import { trainerCountsScripts } from "./trainer-counts.js";
import { opponentEnergyReturnScripts } from "./energy-return-opponent.js";
import { knockoutAttachScripts } from "./energy-attach-after-knockout.js";
import { stadiumRetreatScripts } from "./stadium-retreat.js";
import { typedReduction } from "./combat-damage-reduction.js";
import { poisonScripts } from "./checkup-poison.js";
import { groupedReturns } from "./bench-deck-return.js";
import { endZoneScripts } from "./turn-end-zones.js";
import { onEntryGrass } from "./energy-attach-on-entry.js";
import { unitRouting } from "./energy-unit-routing.js";
import { knockoutEnergyScripts } from "./knockout-energy.js";
import { boardReturnScripts } from "./board-return.js";
import { boardEntryScripts } from "./board-entry-triggers.js";
import { conditionalDamageScripts } from "./combat-conditional-damage.js";
import { energyZoneScripts } from "./energy-zone-selection.js";
import { combatAttackOpsScripts } from "./combat-attack-ops.js";
import { energyReturnScripts } from "./energy-return.js";
import { declarationScripts, lockExecutedSlotNextTurn } from "./attack-restriction.js";
import { twoHeadsBonusCount } from "./coin-damage.js";
import { deckTopSelectionScripts } from "./deck-top-selection.js";
import { benchProtectionScripts } from "./combat-bench-protection.js";
import { boardCounterScripts } from "./board-counters.js";
import { damageHealingScripts } from "./board-damage-healing.js";
import { boardTargetedHealingScripts } from "./board-targeted-healing.js";
import { energyTypedDiscardScripts } from "./energy-typed-discard.js";
import { combatCountBonusScripts } from "./combat-count-bonuses.js";
import { passiveProtectionScripts } from "./combat-protection.js";
import { sourceEnergyRoutingScripts } from "./energy-source-routing.js";
import { blindHandScripts } from "./hand-blind-discard.js";
import { boardSwitchGateScripts } from "./board-switch-gates.js";
import { damageSuppressionScripts } from "./damage-suppression.js";
import { handEnergyCostScripts } from "./hand-energy-cost.js";
import { switchRoutingScripts } from "./energy-switch-routing.js";
import { energyAttachPoolScripts } from "./energy-attach-pool.js";
import { handResetScripts } from "./hand-reset.js";
import { filteredSearchScripts } from "./deck-filtered-search.js";
import { waterEnergySelectionScripts } from "./water-energy-selection.js";
import { energyAttachDeckScripts } from "./energy-attach-deck.js";
import { energyAttachDiscardScripts } from "./energy-attach-discard.js";
import { energyRoutingScripts } from "./energy-routing.js";
import { energyDiscardScripts } from "./energy-discard.js";
import { energySpecialScripts } from "./energy-special.js";
import { deckSearchScripts } from "./deck-search.js";
import { deckTopScripts } from "./deck-top.js";
import { handDrawScripts } from "./hand-draw.js";
import { handControlScripts } from "./hand-control.js";
import { boardRecoveryScripts } from "./board-recovery.js";
import { boardHealingScripts } from "./board-healing.js";
import { salvatore } from "./board-evolution.js";
import { actionGateScripts } from "./action-gates.js";
import { combatPassiveScripts } from "./combat-passives.js";
import { combatTriggerScripts } from "./combat-triggers.js";
import {
  type Position,
  createScriptSet,
  type CardScript,
  type CardScriptSet,
} from "@open-poke-dojo/engine";
import { discardRecovery } from "./recovery.js";
import { passiveScripts } from "./passives.js";
import { resourceScripts } from "./resources.js";
import { energyScripts } from "./energy.js";
import { tacticalScripts } from "./tactics.js";
import { verificationScripts } from "./verification.js";
import { discardTopUpTo, searchSameNameAsDiscardPokemon } from "./deck.js";
import { healDiscardPsychicEnergy, shuffleSelfAndOpponentBench } from "./field.js";
import { inspectHandBottomTrainer, inspectHandParalyzeOnEnergy } from "./hand.js";
import { exchangePrize, inspectPrizes, refillPrizes, swapOpponentPrizeDeckTop } from "./prizes.js";
import { litmusScripts } from "./litmus.js";

import { rewrite } from "./rewrite.js";
import { perfection } from "./perfection.js";
import { energyAttachHandScripts } from "./energy-attach-hand.js";
import { embraceBehavior } from "./embrace.js";
import { festival } from "./festival.js";
import { harmony } from "./harmony.js";

export const historicalScripts = Object.freeze([
  rewrite,
  perfection,
  embraceBehavior,
  festival,
  harmony,
]);
const RULE_SCRIPTS: readonly CardScript[] = [
  ...standardM721bScripts,
  ...attacksAndReturns,
  ...locks,
  ...evolution,
  ...historicalScripts,
  distributeFutureEnergy,
  ...deckSelectionActionScripts,
  switchTransferSourceEnergy,
  transferSwitchedSourceEnergy,
  clearRivalToolsSpecialStadium,
  ...trainerCountsScripts,
  ...opponentEnergyReturnScripts,
  ...knockoutAttachScripts,
  ...stadiumRetreatScripts,
  typedReduction,
  ...poisonScripts,
  ...groupedReturns,
  ...endZoneScripts,
  onEntryGrass,
  unitRouting,
  ...boardEntryScripts,
  ...conditionalDamageScripts,
  ...energyZoneScripts,
  ...combatAttackOpsScripts,
  ...energyReturnScripts,
  ...knockoutEnergyScripts,
  ...boardReturnScripts,
  ...declarationScripts,
  lockExecutedSlotNextTurn,
  twoHeadsBonusCount,
  ...deckTopSelectionScripts,
  ...benchProtectionScripts,
  ...boardCounterScripts,
  ...damageHealingScripts,
  ...boardTargetedHealingScripts,
  ...energyTypedDiscardScripts,
  ...combatCountBonusScripts,
  ...standardAxisScripts,
  ...passiveProtectionScripts,
  ...sourceEnergyRoutingScripts,
  ...blindHandScripts,
  ...boardSwitchGateScripts,
  ...damageSuppressionScripts,
  ...handEnergyCostScripts,
  ...switchRoutingScripts,
  ...energyAttachPoolScripts,
  ...handResetScripts,
  ...filteredSearchScripts,
  ...waterEnergySelectionScripts,
  ...energyAttachHandScripts,
  ...energyAttachDeckScripts,
  ...energyAttachDiscardScripts,
  ...energyRoutingScripts,
  ...energyDiscardScripts,
  ...energySpecialScripts,
  ...deckSearchScripts,
  ...deckTopScripts,
  ...handDrawScripts,
  ...handControlScripts,
  ...boardRecoveryScripts,
  ...boardHealingScripts,
  salvatore,
  ...actionGateScripts,
  ...combatPassiveScripts,
  ...combatTriggerScripts,
  discardRecovery,
  ...passiveScripts,
  ...tacticalScripts,
  ...energyScripts,
  ...resourceScripts,
  searchSameNameAsDiscardPokemon,
  discardTopUpTo,
  inspectHandParalyzeOnEnergy,
  healDiscardPsychicEnergy,
  shuffleSelfAndOpponentBench,
  inspectHandBottomTrainer,
  swapOpponentPrizeDeckTop,
  exchangePrize,
  inspectPrizes,
  refillPrizes,
  ...litmusScripts,
].map((script) =>
  script.effectExecute && !script.validateParams
    ? { ...script, validateParams: (params) => !params || !Object.keys(params).length }
    : script,
);
export function createRulesScriptSet(extra: readonly CardScript[] = []): CardScriptSet {
  return createScriptSet([...RULE_SCRIPTS, ...verificationScripts, ...extra]);
}
export const DEFAULT_RULE_SCRIPTS = createRulesScriptSet();

/** Bind the same rules to low-level queries on an offline snapshot without changing its JSON. */
export function rulesPosition(position: Position, behaviors = DEFAULT_RULE_SCRIPTS): Position {
  return { ...position, behaviors };
}
