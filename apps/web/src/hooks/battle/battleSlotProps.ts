import type { AllocationSlotControl } from "../../components/battle/BattleFieldCard";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { UseBattleInteractionParams } from "./interactionTypes";
import type { BattleUiState } from "./useBattleUiState";
import type { PromptState } from "./useBattlePromptState";
import type {
  BattleLegality,
  FieldDerivations,
  HandDerivations,
  BoardTargets,
} from "./interactionDerivations";
import type { Drag } from "../useBattleGesture";

type PromptMeta = BattleViewEnvelope["view"]["promptMeta"];

function makeAllocationControl(
  { activeBoardPrompt }: BattleLegality,
  { allocateSlotToOptionIdx }: BoardTargets,
  { state: { allocations, setAllocations } }: PromptState,
) {
  const getAllocationControl = (
    key: `${"self" | "opp"}:${number}`,
  ): AllocationSlotControl | null => {
    if (activeBoardPrompt?.kind !== "allocate_counters") return null;
    const allocOptIdx = allocateSlotToOptionIdx.get(key);
    if (allocOptIdx === undefined) return null;
    const total = activeBoardPrompt.total ?? 1;
    const used = allocations.reduce((a, b) => a + b, 0);
    const count = allocations[allocOptIdx] ?? 0;
    const maxPer = activeBoardPrompt.maxPerTarget ?? total;
    const increment = activeBoardPrompt.fixedPerTarget ?? 1;
    return {
      count,
      canInc: used + increment <= total && count + increment <= maxPer,
      canDec: count > 0,
      onInc: () =>
        setAllocations((prev) =>
          prev.map((v, i) =>
            i === allocOptIdx && used + increment <= total && v + increment <= maxPer
              ? v + increment
              : v,
          ),
        ),
      onDec: () =>
        setAllocations((prev) =>
          prev.map((v, i) => (i === allocOptIdx ? Math.max(0, v - increment) : v)),
        ),
    };
  };
  return getAllocationControl;
}
type GetAllocationControl = ReturnType<typeof makeAllocationControl>;

function makePromptSlotFlags(
  { activeBoardPrompt }: BattleLegality,
  { promoteBenchSlots, selectTargetMap, benchRefs, overflowBenchSlots }: BoardTargets,
  { state: { evolveBenchSelected, overflowBenchSelected } }: PromptState,
  getAllocationControl: GetAllocationControl,
) {
  return (slot: number) => {
    const isPromoteTarget = activeBoardPrompt?.kind === "promote" && promoteBenchSlots.has(slot);
    const isSelectTarget =
      activeBoardPrompt?.kind === "select_target" && selectTargetMap.has(`self:${slot}`);
    const evolveRef = benchRefs.get(`self:${slot}`);
    const evolveOrderIdx = evolveRef ? evolveBenchSelected.indexOf(evolveRef) : -1;
    const isEvolveBenchTarget = Boolean(evolveRef);
    const isOverflowBenchTarget =
      activeBoardPrompt?.kind === "overflow" &&
      activeBoardPrompt.overflow?.kind === "bench" &&
      overflowBenchSlots.has(slot);
    const overflowOrderIdx = slot > 0 ? overflowBenchSelected.indexOf(slot - 1) : -1;
    const allocation = getAllocationControl(`self:${slot}`);
    const isAllocTarget = allocation !== null;
    return {
      isPromoteTarget,
      isSelectTarget,
      evolveOrderIdx,
      isEvolveBenchTarget,
      isOverflowBenchTarget,
      overflowOrderIdx,
      allocation,
      isAllocTarget,
    };
  };
}
type PromptSlotFlags = ReturnType<ReturnType<typeof makePromptSlotFlags>>;

function makeModeSlotFlags(
  { activeBoardPrompt }: BattleLegality,
  { mode }: BattleUiState,
  { retreatAnalysis, scriptTargetSlots, candyBasicTargets }: FieldDerivations,
  { dragCandyTargets, validFieldTargets }: HandDerivations,
) {
  return (
    slot: number,
    {
      isPromoteTarget,
      isSelectTarget,
      isEvolveBenchTarget,
      isOverflowBenchTarget,
      isAllocTarget,
    }: PromptSlotFlags,
  ) => {
    const isRetreatBenchTarget =
      mode.kind === "retreat" && retreatAnalysis.legalBenchSlots.has(slot);
    const isScriptTarget = mode.kind === "card_action" && scriptTargetSlots.has(slot);
    const isCandyTarget =
      (mode.kind === "candy" && candyBasicTargets.has(slot)) || dragCandyTargets.has(slot);
    const handTargetActions =
      !activeBoardPrompt && mode.kind === "idle" ? validFieldTargets.get(slot) : undefined;
    const isHandTarget = Boolean(handTargetActions && handTargetActions.length > 0);

    const validTarget =
      isPromoteTarget ||
      isSelectTarget ||
      isEvolveBenchTarget ||
      isOverflowBenchTarget ||
      isAllocTarget ||
      isRetreatBenchTarget ||
      isScriptTarget ||
      isCandyTarget ||
      isHandTarget;
    return { validTarget, isScriptTarget, handTargetActions };
  };
}
type ModeSlotFlags = ReturnType<ReturnType<typeof makeModeSlotFlags>>;

function makeSelectionFlags(
  { activeBoardPrompt }: BattleLegality,
  { mode, selected }: BattleUiState,
  { state: { transferSourceSlot } }: PromptState,
  promptMeta: PromptMeta,
) {
  return (
    slot: number,
    { evolveOrderIdx, overflowOrderIdx }: PromptSlotFlags,
    { handTargetActions }: ModeSlotFlags,
  ) => {
    const isTransferSource =
      activeBoardPrompt &&
      (activeBoardPrompt.reason === "counter_target" ||
        activeBoardPrompt.reason === "counter_count") &&
      (promptMeta?.transferFrom ?? transferSourceSlot) === slot;

    const isSelected =
      evolveOrderIdx >= 0 ||
      overflowOrderIdx >= 0 ||
      Boolean(isTransferSource) ||
      (mode.kind === "candy" && mode.targetSlot === slot) ||
      (mode.kind === "context" && mode.slot === slot) ||
      (selected?.kind === "field" && selected.owner === "self" && selected.slot === slot);

    const hasCandyAction = Boolean(
      handTargetActions?.some((a) => a.kind === "evolve" && Boolean(a.candy)),
    );
    return { isTransferSource, isSelected, hasCandyAction };
  };
}
type SelectionFlags = ReturnType<ReturnType<typeof makeSelectionFlags>>;

const benchVerbs: Record<string, string> = {
  evolve_bench: "进化",
  evolve_from_deck: "进化",
  heal_bench: "回复",
  discard_bench: "弃置",
  keep_bench: "保留",
};
export function benchSelectionLabel(desc: string | undefined, index: number) {
  return (benchVerbs[desc ?? ""] ?? "已选") + " #" + (index + 1);
}

function getSlotTag(
  desc: string | undefined,
  slot: number,
  { mode }: BattleUiState,
  { evolveOrderIdx, overflowOrderIdx }: PromptSlotFlags,
  { isTransferSource, hasCandyAction }: SelectionFlags,
) {
  let tag: { label: string; tone: "mint" | "gold" | "blue" | "purple" | "coral" } | null = null;
  if (evolveOrderIdx >= 0) {
    tag = { label: benchSelectionLabel(desc, evolveOrderIdx), tone: "blue" };
  } else if (overflowOrderIdx >= 0) {
    tag = { label: `弃置 #${overflowOrderIdx + 1}`, tone: "coral" };
  } else if (isTransferSource) {
    tag = { label: "移出来源", tone: "blue" };
  } else if (mode.kind === "candy" && mode.targetSlot === slot) {
    tag = { label: "已选基础", tone: "blue" };
  } else if (hasCandyAction) {
    tag = { label: "神奇糖果", tone: "gold" };
  }
  return tag;
}

function isSelfSlotDimmed(
  slot: number,
  seat: UseBattleInteractionParams["seat"],
  activeBoardPrompt: BattleLegality["activeBoardPrompt"],
  mode: BattleUiState["mode"],
  promptMeta: PromptMeta,
  validTarget: boolean,
  isScriptTarget: boolean,
  isTransferSource: SelectionFlags["isTransferSource"],
) {
  const targetSeat = activeBoardPrompt?.targetSeat ?? promptMeta?.targetSeat;
  return Boolean(
    (activeBoardPrompt &&
      (activeBoardPrompt.kind === "promote" ||
        (activeBoardPrompt.kind === "select_cards" && activeBoardPrompt.zone === "bench") ||
        (activeBoardPrompt.kind === "overflow" && activeBoardPrompt.overflow?.kind === "bench") ||
        (activeBoardPrompt.kind === "select_target" && targetSeat === seat)) &&
      !validTarget &&
      !isTransferSource) ||
    (mode.kind === "card_action" && !isScriptTarget && slot !== mode.sourceSlot),
  );
}

function makeSlotPresentation(
  { seat }: UseBattleInteractionParams,
  { activeBoardPrompt }: BattleLegality,
  { mode, selected }: BattleUiState,
  { abilityReadySlots }: FieldDerivations,
  promptMeta: PromptMeta,
  drag: Drag | null,
) {
  return (
    slot: number,
    { validTarget, isScriptTarget }: ModeSlotFlags,
    { isTransferSource }: SelectionFlags,
  ) => {
    const showAbilityReady =
      !activeBoardPrompt &&
      mode.kind === "idle" &&
      !selected &&
      !drag &&
      abilityReadySlots.has(slot);

    const dimmed = isSelfSlotDimmed(
      slot,
      seat,
      activeBoardPrompt,
      mode,
      promptMeta,
      validTarget,
      isScriptTarget,
      isTransferSource,
    );
    return { showAbilityReady, dimmed };
  };
}

export function makeSlotProps(
  params: UseBattleInteractionParams,
  legal: BattleLegality,
  state: BattleUiState,
  prompts: PromptState,
  field: FieldDerivations,
  hand: HandDerivations,
  targets: BoardTargets,
  promptMeta: PromptMeta,
  drag: Drag | null,
) {
  const getAllocationControl = makeAllocationControl(legal, targets, prompts);
  const promptFlags = makePromptSlotFlags(legal, targets, prompts, getAllocationControl);
  const modeFlags = makeModeSlotFlags(legal, state, field, hand);
  const selectionFlags = makeSelectionFlags(legal, state, prompts, promptMeta);
  const present = makeSlotPresentation(params, legal, state, field, promptMeta, drag);
  const { validFieldTargets, dragCandyTargets } = hand;
  const getSelfSlotProps = (slot: number) => {
    const p = promptFlags(slot);
    const m = modeFlags(slot, p);
    const s = selectionFlags(slot, p, m);
    const { validTarget } = m;
    const { isSelected } = s;
    const { allocation } = p;
    const tag = getSlotTag(legal.activeBoardPrompt?.filterDesc, slot, state, p, s);
    const { showAbilityReady, dimmed } = present(slot, m, s);
    return {
      validTarget,
      selected: isSelected,
      abilityReady: showAbilityReady,
      aiming: drag?.target === slot && (validFieldTargets.has(slot) || dragCandyTargets.has(slot)),
      dimmed,
      tag,
      allocation,
    };
  };
  const { activeBoardPrompt } = legal;
  const { selectTargetMap } = targets;
  const { selected } = state;
  const { transferTargetSlot } = prompts.state;
  const getOppSlotProps = (slot: number) => {
    const isSelectTarget =
      activeBoardPrompt?.kind === "select_target" && selectTargetMap.has(`opp:${slot}`);
    const allocation = getAllocationControl(`opp:${slot}`);
    const isAllocTarget = allocation !== null;
    const isTransferTarget =
      activeBoardPrompt?.reason === "counter_count" &&
      (promptMeta?.transferTo ?? transferTargetSlot) === slot;

    const benchRef = targets.benchRefs.get(`opp:${slot}`);
    const index = benchRef ? prompts.state.evolveBenchSelected.indexOf(benchRef) : -1;
    const validTarget = isSelectTarget || isAllocTarget || !!benchRef;
    const isSelected =
      index >= 0 ||
      Boolean(isTransferTarget) ||
      (selected?.kind === "field" && selected.owner === "opp" && selected.slot === slot);

    const tag =
      index >= 0
        ? ({
            label: benchSelectionLabel(activeBoardPrompt?.filterDesc, index),
            tone: "blue",
          } as const)
        : isTransferTarget
          ? ({ label: "接收目标", tone: "coral" } as const)
          : null;

    return { validTarget, selected: isSelected, tag, allocation };
  };
  return { getSelfSlotProps, getOppSlotProps };
}
