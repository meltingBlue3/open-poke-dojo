import { canPeekBoard } from "../components/battle/logic/promptTargets";
import { useBattleGesture } from "./useBattleGesture";
import { useBattleUiState } from "./battle/useBattleUiState";
import { useBattlePromptState, useBattlePromptSync } from "./battle/useBattlePromptState";
import {
  useBattleLegality,
  useHandDerivations,
  getFieldDerivations,
  getBoardTargets,
  getCostTray,
} from "./battle/interactionDerivations";
import { useBattleResetEffects } from "./battle/useBattleResetEffects";
import { useBattleEscape, useBattlePeekKeyboard } from "./battle/useBattleKeyboard";
import { makeBattleDispatch } from "./battle/battleDispatch";
import { makeHandHandlers } from "./battle/battleHandHandlers";
import { makePromptHandlers } from "./battle/battlePromptHandlers";
import { makeFieldHandlers } from "./battle/battleFieldHandlers";
import { makePointerDropHandler } from "./battle/battleDragDrop";
import { makeSlotProps } from "./battle/battleSlotProps";
import type { UseBattleInteractionParams } from "./battle/interactionTypes";
export type { UseBattleInteractionParams } from "./battle/interactionTypes";

export function useBattleInteraction(params: UseBattleInteractionParams) {
  const {
    env,
    seat,
    isTouchInput,
    dragSensitivity,
    onInspectFieldEntity,
    isPortraitBoard,
    zoomCard,
    zoomCollection = null,
  } = params;
  const local = useBattleUiState(params);
  const { state } = local;
  const prompts = useBattlePromptState();
  const { legal, obsVersion } = useBattleLegality(params);
  useBattleResetEffects(params, obsVersion, state, legal);
  const promptMeta = env?.view.promptMeta ?? null;
  useBattlePromptSync(legal.activeBoardPrompt, promptMeta, prompts);
  const gesture = useBattleGesture(
    isTouchInput,
    obsVersion,
    seat,
    dragSensitivity,
    legal.playableHandRefs,
    onInspectFieldEntity,
    isPortraitBoard,
  );
  const { drag } = gesture;
  const zoomOpen = Boolean(zoomCard || zoomCollection);
  useBattleEscape(state, gesture, zoomOpen);
  const canPeek = canPeekBoard(legal.rawPrompt, legal.activeBoardPrompt, legal.controlsLocked);
  useBattlePeekKeyboard(canPeek, zoomOpen, state);
  const hand = useHandDerivations(state, legal, drag);
  const field = getFieldDerivations(params, state, legal);
  const targets = getBoardTargets(params, legal);
  const dispatch = makeBattleDispatch(params, local);
  const handHandlers = makeHandHandlers(params, state, legal, field, dispatch);
  const promptHandlers = makePromptHandlers(legal, targets, state, prompts, dispatch);
  const fieldHandlers = makeFieldHandlers(
    params,
    state,
    legal,
    field,
    hand,
    dispatch,
    promptHandlers,
  );
  const handlePointerUpDrop = makePointerDropHandler(
    gesture,
    drag,
    state,
    legal,
    dispatch,
    handHandlers,
  );
  const slots = makeSlotProps(
    params,
    legal,
    state,
    prompts,
    field,
    hand,
    targets,
    promptMeta,
    drag,
  );
  return assembleBattleInteraction(
    legal,
    state,
    canPeek,
    getCostTray(state, legal),
    gesture,
    hand,
    field,
    prompts.state,
    dispatch,
    handHandlers,
    fieldHandlers,
    handlePointerUpDrop,
    slots,
  );
}

function assembleBattleInteraction(
  legal: ReturnType<typeof useBattleLegality>["legal"],
  state: ReturnType<typeof useBattleUiState>["state"],
  canPeek: boolean,
  cost: ReturnType<typeof getCostTray>,
  gesture: ReturnType<typeof useBattleGesture>,
  hand: ReturnType<typeof useHandDerivations>,
  field: ReturnType<typeof getFieldDerivations>,
  prompts: ReturnType<typeof useBattlePromptState>["state"],
  dispatch: ReturnType<typeof makeBattleDispatch>,
  handHandlers: ReturnType<typeof makeHandHandlers>,
  fieldHandlers: ReturnType<typeof makeFieldHandlers>,
  handlePointerUpDrop: ReturnType<typeof makePointerDropHandler>,
  slots: ReturnType<typeof makeSlotProps>,
) {
  return {
    controlsLocked: legal.controlsLocked,
    legalActions: legal.legalActions,
    rawPrompt: legal.rawPrompt,
    activeBoardPrompt: legal.activeBoardPrompt,
    selected: state.selected,
    setSelected: state.setSelected,
    mode: state.mode,
    setMode: state.setMode,
    system: state.system,
    setSystem: state.setSystem,
    askAttack: state.askAttack,
    setAskAttack: state.setAskAttack,
    confirmAttack: state.confirmAttack,
    setConfirmAttack: state.setConfirmAttack,
    aim: state.aim,
    setAim: state.setAim,
    hoverPrint: state.hoverPrint,
    setHoverPrint: state.setHoverPrint,
    logFilter: state.logFilter,
    setLogFilter: state.setLogFilter,
    floatingLogOpen: state.floatingLogOpen,
    setFloatingLogOpen: state.setFloatingLogOpen,
    peek: state.peek,
    setPeek: state.setPeek,
    canPeek,
    peekSummary: state.peekSummary,
    setPeekSummary: state.setPeekSummary,
    sidebarTab: state.sidebarTab,
    setSidebarTab: state.setSidebarTab,
    mobileSheetOpen: state.mobileSheetOpen,
    setMobileSheetOpen: state.setMobileSheetOpen,
    zoneModal: state.zoneModal,
    setZoneModal: state.setZoneModal,
    costTrayCardRef: state.costTrayCardRef,
    setCostTrayCardRef: state.setCostTrayCardRef,
    costTrayDiscards: state.costTrayDiscards,
    setCostTrayDiscards: state.setCostTrayDiscards,
    requiredCostDiscards: cost.requiredCostDiscards,
    matchingCostAction: cost.matchingCostAction,
    attackAnim: state.attackAnim,
    gesture,
    drag: gesture.drag,
    dragHasTarget: hand.dragHasTarget,
    dragLocked: hand.dragLocked,
    activeHandRef: hand.activeHandRef,
    directHandAction: hand.directHandAction,
    validFieldTargets: hand.validFieldTargets,
    multiCardTrainerActions: hand.multiCardTrainerActions,
    playableHandRefs: legal.playableHandRefs,
    candyEvolveActions: legal.candyEvolveActions,
    candyStage2HandRefs: field.candyStage2HandRefs,
    embraceActions: legal.embraceActions,
    retreatActions: legal.retreatActions,
    retreatAnalysis: field.retreatAnalysis,
    discardPsychicCount: field.discardPsychicCount,
    allocations: prompts.allocations,
    setAllocations: prompts.setAllocations,
    evolveBenchSelected: prompts.evolveBenchSelected,
    overflowBenchSelected: prompts.overflowBenchSelected,
    setOverflowBenchSelected: prompts.setOverflowBenchSelected,
    transferSourceSlot: prompts.transferSourceSlot,
    transferTargetSlot: prompts.transferTargetSlot,
    transferHoverSlot: prompts.transferHoverSlot,
    setTransferHoverSlot: prompts.setTransferHoverSlot,
    fireAction: dispatch.fireAction,
    submitDecision: dispatch.submitDecision,
    handleStartRetreat: handHandlers.handleStartRetreat,
    handleToggleRetreatDiscard: handHandlers.handleToggleRetreatDiscard,
    handleSelectHandCard: handHandlers.handleSelectHandCard,
    handleSelfFieldClick: fieldHandlers.handleSelfFieldClick,
    handleOppFieldClick: fieldHandlers.handleOppFieldClick,
    handlePointerUpDrop,
    getSelfSlotProps: slots.getSelfSlotProps,
    getOppSlotProps: slots.getOppSlotProps,
  };
}
