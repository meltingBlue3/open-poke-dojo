// Public compatibility facade; leaf modules must not import this barrel.
export {
  type SelectedSubject,
  type BoardInteractionMode,
  type BattlePlayerView,
  asLiveEntity,
  getEntityAtSlot,
} from "./logic/models";
export {
  describeActionKind,
  actionSourceSlots,
  countScriptChoices,
  getPlayableHandRefs,
  getCandyEvolveActions,
  getValidFieldTargetsForHand,
  getAbilityReadySlots,
  shouldExitCardActionMode,
  canSatisfyEnergyCost,
  getAttackDisabledReason,
  slotHasContextActions,
} from "./logic/actions";
export {
  type RetreatEnergyOption,
  type RetreatAnalysis,
  analyzeRetreatState,
} from "./logic/retreat";
export {
  type ResolvedBoardTarget,
  resolvePromptTarget,
  buildAllocateTargetMap,
  canPeekBoard,
  isBoardDirectPrompt,
  benchIndexFromSearchRef,
} from "./logic/promptTargets";
export { describePeekSummary, describeBoardPromptTitle } from "./logic/promptText";
export { type TurnQuotaItem, getTurnQuotaItems } from "./logic/turnQuota";
export { buildEntityZoomCollection } from "./logic/zoom";
export { actionName } from "./presentation";
