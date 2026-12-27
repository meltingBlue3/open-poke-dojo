import { standardSupportScripts } from "./sv-standard-support.js";
import { opposingEnergyScripts } from "./sv-energy-transfer.js";
import { standardAttackScripts } from "./sv-combinators.js";
import { waveFourScripts } from "./sv-std-w4-staples.js";
import { waveThreePassiveScripts } from "./sv-w3-passives.js";
import { waveThreeScripts } from "./sv-std-w3-staples.js";
import { waveThreeAdvancedScripts } from "./sv-w3-advanced.js";
import { waveTwoScripts } from "./sv-std-w2-staples.js";
import { gholdengoScripts } from "./sv-gholdengo.js";
import { stdTrainerScripts } from "./sv-std-trainers.js";
import { brock } from "./sv-brock.js";
import { dragapultStaples } from "./sv-dragapult-staples.js";
import { crispin } from "./sv-crispin.js";
import { sada } from "./sv-sada.js";
import { discardBoard, discardOpponentTop, healAll } from "./sv-staples.js";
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
import { exchangePrize, swapOpponentPrizeDeckTop } from "./prizes.js";
import { litmusScripts } from "./litmus.js";

import { rewrite } from "./rewrite.js";
import { perfection } from "./perfection.js";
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
  ...historicalScripts,
  ...gholdengoScripts,
  ...waveTwoScripts,
  ...waveThreeScripts,
  ...waveThreePassiveScripts,
  ...waveThreeAdvancedScripts,
  ...waveFourScripts,
  ...standardAttackScripts,
  ...opposingEnergyScripts,
  ...standardSupportScripts,
  ...stdTrainerScripts,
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
  ...litmusScripts,
  brock,
  ...dragapultStaples,
  crispin,
  sada,
  discardBoard,
  discardOpponentTop,
  healAll,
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
