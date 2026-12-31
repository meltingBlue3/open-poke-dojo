import type { PointerEvent as ReactPointerEvent } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { getValidFieldTargetsForHand } from "../../components/battle/logic/actions";
import type { Drag, useBattleGesture } from "../useBattleGesture";
import type { BattleUiState } from "./useBattleUiState";
import type { BattleLegality } from "./interactionDerivations";
import type { BattleDispatch } from "./battleDispatch";

function freePlay(ref: string, actions: readonly Action[]) {
  return actions.find(
    (a) =>
      (a.kind === "play" && a.card === ref) ||
      (a.kind === "stadium" && a.card === ref) ||
      (a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === ref),
  );
}
function slotAt(x: number, y: number) {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-field-slot]");
  return el ? Number(el.dataset.fieldSlot) : null;
}
function candyTargetsFor(ref: string, actions: BattleLegality["candyEvolveActions"]) {
  return new Set(actions.filter((a) => a.candy === ref).map((a) => a.target));
}
export function makePointerDropHandler(
  gesture: ReturnType<typeof useBattleGesture>,
  drag: Drag | null,
  { setSelected, setMode }: BattleUiState,
  { controlsLocked, activeBoardPrompt, legalActions, candyEvolveActions }: BattleLegality,
  { fireAction }: BattleDispatch,
) {
  const handlePointerUpDrop = (event: ReactPointerEvent<HTMLDivElement>) => {
    const activeDrag = gesture.resolveDrop(event.clientX, event.clientY) ?? drag;
    if (!activeDrag || !gesture.hasPointer() || !event.isPrimary || event.button !== 0) return;
    gesture.cancel();
    if (activeDrag.blocked || controlsLocked || activeBoardPrompt) return;
    const slotNum = slotAt(event.clientX, event.clientY);
    const dropTargets = getValidFieldTargetsForHand(activeDrag.ref, legalActions);
    const dropCandyTargets = candyTargetsFor(activeDrag.ref, candyEvolveActions);
    const dropDirectAction = freePlay(activeDrag.ref, legalActions);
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

    if (activeDrag.ready && dropDirectAction && !dropTargets.size && !dropCandyTargets.size) {
      fireAction(dropDirectAction);
      return;
    }
    setMode({ kind: "idle" });
    setSelected(null);
  };
  return handlePointerUpDrop;
}
