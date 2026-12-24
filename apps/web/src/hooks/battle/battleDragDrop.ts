import type { PointerEvent as ReactPointerEvent } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { getValidFieldTargetsForHand } from "../../components/battle/logic/actions";
import type { Drag, useBattleGesture } from "../useBattleGesture";
import type { BattleUiState } from "./useBattleUiState";
import type { BattleLegality } from "./interactionDerivations";
import type { BattleDispatch } from "./battleDispatch";
import type { HandHandlers } from "./battleHandHandlers";

export function makePointerDropHandler(
  gesture: ReturnType<typeof useBattleGesture>,
  drag: Drag | null,
  { setSelected, setMode }: BattleUiState,
  { controlsLocked, activeBoardPrompt, legalActions, candyEvolveActions }: BattleLegality,
  { fireAction }: BattleDispatch,
  { handleSelectHandCard }: HandHandlers,
) {
  const handleReadyDrop = (
    activeDrag: Drag,
    slotNum: number | null,
    dropTargets: Map<number, Action[]>,
    dropDirectAction: Action | null,
  ) => {
    if (!activeDrag.ready) return;
    if (dropDirectAction) {
      fireAction(dropDirectAction);
    } else if (slotNum === null && dropTargets.size === 1) {
      const [onlySlot, onlyActions] = Array.from(dropTargets.entries())[0]!;
      if (
        onlyActions.length === 1 &&
        (onlyActions[0]!.kind === "attach" ||
          onlyActions[0]!.kind === "evolve" ||
          onlyActions[0]!.kind === "tool")
      ) {
        fireAction(onlyActions[0]!);
      } else if (onlyActions.length > 1) {
        setMode({
          kind: "hand_multi_action",
          cardRef: activeDrag.ref,
          targetSlot: onlySlot,
          actions: onlyActions,
        });
      } else {
        handleSelectHandCard(activeDrag.ref, activeDrag.print);
      }
    } else {
      handleSelectHandCard(activeDrag.ref, activeDrag.print);
    }
  };
  const handlePointerUpDrop = (event: ReactPointerEvent<HTMLDivElement>) => {
    const activeDrag = gesture.resolveDrop(event.clientX, event.clientY) ?? drag;
    if (!activeDrag || !gesture.hasPointer() || !event.isPrimary || event.button !== 0) return;
    gesture.cancel();
    if (activeDrag.blocked || controlsLocked || activeBoardPrompt) return;
    const slotEl = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-field-slot]");
    const slotNum = slotEl ? Number(slotEl.dataset.fieldSlot) : null;

    const dropTargets = getValidFieldTargetsForHand(activeDrag.ref, legalActions);
    const dropCandyTargets = new Set<number>();
    for (const act of candyEvolveActions) {
      if (act.candy === activeDrag.ref) dropCandyTargets.add(act.target);
    }
    const dropDirectAction =
      legalActions.find(
        (a) =>
          (a.kind === "play" && a.card === activeDrag.ref) ||
          (a.kind === "stadium" && a.card === activeDrag.ref) ||
          (a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === activeDrag.ref),
      ) ?? null;

    if (slotNum !== null && dropCandyTargets.has(slotNum)) {
      setSelected({ kind: "hand", ref: activeDrag.ref, printId: activeDrag.print });
      setMode({
        kind: "candy",
        candyRef: activeDrag.ref,
        targetSlot: slotNum,
        stage2Ref: null,
      });
      return;
    }

    const slotActions = slotNum !== null ? dropTargets.get(slotNum) : undefined;
    if (slotActions && slotActions.length > 0) {
      if (slotActions.length === 1) {
        fireAction(slotActions[0]!);
      } else {
        setMode({
          kind: "hand_multi_action",
          cardRef: activeDrag.ref,
          targetSlot: slotNum!,
          actions: slotActions,
        });
      }
      return;
    }

    handleReadyDrop(activeDrag, slotNum, dropTargets, dropDirectAction);
  };
  return handlePointerUpDrop;
}
