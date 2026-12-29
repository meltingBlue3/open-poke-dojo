import { useMemo } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { asLiveEntity, type BattlePlayerView } from "../../components/battle/logic/models";
import {
  countScriptChoices,
  matchingActions,
  getAbilityReadySlots,
  getCandyEvolveActions,
  getPlayableHandRefs,
  getValidFieldTargetsForHand,
} from "../../components/battle/logic/actions";
import { analyzeRetreatState } from "../../components/battle/logic/retreat";
import {
  benchIndexFromSearchRef,
  buildAllocateTargetMap,
  isBoardDirectPrompt,
  resolvePromptTarget,
} from "../../components/battle/logic/promptTargets";
import type { Drag } from "../useBattleGesture";
import type { BattleUiState } from "./useBattleUiState";
import type { UseBattleInteractionParams } from "./interactionTypes";

export function useBattleLegality({
  env,
  seat,
  isSpectator,
  isPaused,
  commandPending,
}: UseBattleInteractionParams) {
  const controlsLocked = isSpectator || isPaused || commandPending;
  const obsVersion = env?.observerVersion ?? -1;

  const legalActions = useMemo(
    () => (controlsLocked ? [] : (env?.legalActions ?? [])),
    [env?.legalActions, controlsLocked],
  );
  const rawPrompt = !controlsLocked ? (env?.prompt ?? null) : null;
  const activeBoardPrompt =
    rawPrompt && rawPrompt.seat === seat && isBoardDirectPrompt(rawPrompt) ? rawPrompt : null;

  const scriptActions = useMemo(
    () =>
      legalActions.filter(
        (a): a is Extract<Action, { kind: "card_action" }> => a.kind === "card_action",
      ),
    [legalActions],
  );
  const retreatActions = useMemo(
    () =>
      legalActions.filter((a): a is Extract<Action, { kind: "retreat" }> => a.kind === "retreat"),
    [legalActions],
  );
  const candyEvolveActions = useMemo(() => getCandyEvolveActions(legalActions), [legalActions]);
  const playableHandRefs = useMemo(() => getPlayableHandRefs(legalActions), [legalActions]);
  return {
    legal: {
      controlsLocked,
      legalActions,
      rawPrompt,
      activeBoardPrompt,
      scriptActions,
      retreatActions,
      candyEvolveActions,
      playableHandRefs,
    },
    obsVersion,
  };
}
export type BattleLegality = ReturnType<typeof useBattleLegality>["legal"];

export function useHandDerivations(
  { selected }: BattleUiState,
  { legalActions, candyEvolveActions }: BattleLegality,
  drag: Drag | null,
) {
  const activeHandRef = drag?.ref ?? (selected?.kind === "hand" ? selected.ref : null);
  const validFieldTargets = useMemo(
    () => getValidFieldTargetsForHand(activeHandRef, legalActions),
    [activeHandRef, legalActions],
  );

  const dragCandyTargets = useMemo(() => {
    const slots = new Set<number>();
    if (!drag) return slots;
    for (const act of candyEvolveActions) {
      if (act.candy === drag.ref) slots.add(act.target);
    }
    return slots;
  }, [drag, candyEvolveActions]);

  const directHandAction = useMemo(() => {
    if (!activeHandRef) return null;
    return (
      legalActions.find(
        (a) =>
          (a.kind === "play" && a.card === activeHandRef) ||
          (a.kind === "stadium" && a.card === activeHandRef) ||
          (a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === activeHandRef),
      ) ?? null
    );
  }, [activeHandRef, legalActions]);

  const multiCardTrainerActions = useMemo(() => {
    if (!activeHandRef) return [];
    return legalActions.filter(
      (a): a is Extract<Action, { kind: "trainer" }> =>
        a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === activeHandRef,
    );
  }, [activeHandRef, legalActions]);
  const dragHasTarget = validFieldTargets.size > 0 || dragCandyTargets.size > 0;
  const dragLocked =
    drag !== null &&
    drag.target !== null &&
    (validFieldTargets.has(drag.target) || dragCandyTargets.has(drag.target));
  return {
    activeHandRef,
    validFieldTargets,
    dragCandyTargets,
    directHandAction,
    multiCardTrainerActions,
    dragHasTarget,
    dragLocked,
  };
}
export type HandDerivations = ReturnType<typeof useHandDerivations>;

export function getFieldDerivations(
  { env, seat, isSpectator, isPaused, commandPending }: UseBattleInteractionParams,
  { mode }: BattleUiState,
  { legalActions, scriptActions, retreatActions, candyEvolveActions }: BattleLegality,
) {
  const selfPlayer: BattlePlayerView | null = env ? env.view.players[seat] : null;
  const selfActiveEntity = selfPlayer ? asLiveEntity(selfPlayer.active) : null;

  const abilityReadySlots = selfPlayer ? getAbilityReadySlots(legalActions) : new Set<number>();
  const visualScriptActions =
    !isSpectator && !isPaused
      ? (env?.legalActions ?? []).filter(
          (a): a is Extract<Action, { kind: "card_action" }> => a.kind === "card_action",
        )
      : [];
  const available = matchingActions(commandPending ? visualScriptActions : scriptActions, mode);
  const scriptChoiceCount = countScriptChoices(available);
  const scriptTargetSlots = new Set(available.flatMap((a) => a.targets?.slice(0, 1) ?? []));

  const retreatAnalysis = analyzeRetreatState(
    retreatActions,
    selfActiveEntity,
    mode.kind === "retreat" ? mode.selectedDiscard : [],
  );

  const candyBasicTargets = new Set<number>();
  const candyStage2HandRefs = new Set<string>();
  if (mode.kind === "candy") {
    for (const act of candyEvolveActions) {
      if (act.candy !== mode.candyRef) continue;
      if (mode.stage2Ref === null || act.card === mode.stage2Ref) {
        candyBasicTargets.add(act.target);
      }
      if (mode.targetSlot === null || act.target === mode.targetSlot) {
        candyStage2HandRefs.add(act.card);
      }
    }
  }
  return {
    selfPlayer,
    selfActiveEntity,
    abilityReadySlots,
    scriptChoiceCount,
    scriptTargetSlots,
    retreatAnalysis,
    candyBasicTargets,
    candyStage2HandRefs,
  };
}
export type FieldDerivations = ReturnType<typeof getFieldDerivations>;

function benchSelectionRefs(
  prompt: BattleLegality["activeBoardPrompt"],
  env: UseBattleInteractionParams["env"],
) {
  const refs = new Map<string, string>();
  if (prompt?.kind !== "select_cards" || prompt.zone !== "bench") return refs;
  const target = prompt.targetSeat ?? env?.view.promptMeta?.targetSeat ?? prompt.seat;
  const owner = target === prompt.seat ? "self" : "opp";
  for (const opt of prompt.options) {
    const ref = String(opt);
    const index = benchIndexFromSearchRef(ref);
    if (index !== null) refs.set(`${owner}:${index + 1}`, ref);
  }
  return refs;
}

export function getBoardTargets(
  { env, seat, catalog }: Pick<UseBattleInteractionParams, "env" | "seat" | "catalog">,
  { activeBoardPrompt }: Pick<BattleLegality, "activeBoardPrompt">,
) {
  const selectTargetMap = new Map<string, string>();
  if (env && activeBoardPrompt?.kind === "select_target") {
    for (const opt of activeBoardPrompt.options) {
      const targetRef = String(opt);
      const resolved = resolvePromptTarget(catalog, targetRef, seat, env, false);
      if (resolved) {
        selectTargetMap.set(`${resolved.owner}:${resolved.slot}`, targetRef);
      }
    }
  }

  const promoteBenchSlots = new Set<number>();
  if (activeBoardPrompt?.kind === "promote") {
    for (const opt of activeBoardPrompt.options) {
      promoteBenchSlots.add(Number(opt) + 1);
    }
  }

  const overflowBenchSlots = new Set<number>();
  if (activeBoardPrompt?.kind === "overflow" && activeBoardPrompt.overflow?.kind === "bench") {
    for (const opt of activeBoardPrompt.options) {
      overflowBenchSlots.add(Number(opt) + 1);
    }
  }

  const allocateSlotToOptionIdx = env
    ? buildAllocateTargetMap(activeBoardPrompt, catalog, seat, env)
    : new Map<string, number>();
  return {
    selectTargetMap,
    promoteBenchSlots,
    benchRefs: benchSelectionRefs(activeBoardPrompt, env),
    overflowBenchSlots,
    allocateSlotToOptionIdx,
  };
}
export type BoardTargets = ReturnType<typeof getBoardTargets>;

export function getCostTray(
  { costTrayCardRef, costTrayDiscards }: BattleUiState,
  { legalActions }: BattleLegality,
) {
  // Strict cost discard tray (for pair-play trainers)
  const costTrayActions = costTrayCardRef
    ? legalActions.filter(
        (a): a is Extract<Action, { kind: "trainer" }> =>
          a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === costTrayCardRef,
      )
    : [];
  const requiredCostDiscards = costTrayActions[0] ? costTrayActions[0].cards.length - 1 : 0;
  const matchingCostAction = costTrayCardRef
    ? costTrayActions.find((a) => {
        const rest = a.cards.slice(1);
        return (
          rest.length === costTrayDiscards.length && rest.every((r) => costTrayDiscards.includes(r))
        );
      })
    : undefined;
  return { requiredCostDiscards, matchingCostAction };
}
