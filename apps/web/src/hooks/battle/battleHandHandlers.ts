import type { BattleUiState } from "./useBattleUiState";
import type { UseBattleInteractionParams } from "./interactionTypes";
import type { BattleLegality, FieldDerivations } from "./interactionDerivations";
import type { BattleDispatch } from "./battleDispatch";
import { getValidFieldTargetsForHand } from "../../components/battle/logic/actions";
import { analyzeRetreatState } from "../../components/battle/logic/retreat";

export function makeHandHandlers(
  { useSheetInspector }: UseBattleInteractionParams,
  {
    setSelected,
    setMode,
    mode,
    setCostTrayCardRef,
    setCostTrayDiscards,
    setSidebarTab,
    setMobileSheetOpen,
  }: BattleUiState,
  { retreatActions, activeBoardPrompt, candyEvolveActions, legalActions }: BattleLegality,
  { selfActiveEntity, candyStage2HandRefs }: FieldDerivations,
  { fireAction }: BattleDispatch,
) {
  const handleStartRetreat = () => {
    if (retreatActions.length === 0) return;
    const init = analyzeRetreatState(retreatActions, selfActiveEntity, []);
    setSelected(null);
    if (init.isFree) {
      setMode({ kind: "retreat", selectedDiscard: [] });
    } else if (init.singleDiscardPreset) {
      setMode({ kind: "retreat", selectedDiscard: init.singleDiscardPreset });
    } else {
      setMode({ kind: "retreat", selectedDiscard: [] });
    }
  };

  const handleToggleRetreatDiscard = (attIdx: number) => {
    setMode((prev) => {
      if (prev.kind !== "retreat") return prev;
      const next = prev.selectedDiscard.includes(attIdx)
        ? prev.selectedDiscard.filter((x) => x !== attIdx)
        : [...prev.selectedDiscard, attIdx];
      return { kind: "retreat", selectedDiscard: next };
    });
  };

  const handleSelectHandCard = (ref: string, printId: number) => {
    if (activeBoardPrompt) return;

    if (mode.kind === "candy") {
      if (ref === mode.candyRef) {
        setMode({ kind: "idle" });
        setSelected(null);
        return;
      }
      if (candyStage2HandRefs.has(ref)) {
        if (mode.targetSlot !== null) {
          const match = candyEvolveActions.find(
            (a) => a.candy === mode.candyRef && a.target === mode.targetSlot && a.card === ref,
          );
          if (match) {
            fireAction(match);
            return;
          }
        } else {
          setMode({
            kind: "candy",
            candyRef: mode.candyRef,
            targetSlot: null,
            stage2Ref: ref,
          });
          setSelected({ kind: "hand", ref, printId });
          return;
        }
      }
    }

    if (candyEvolveActions.some((a) => a.candy === ref)) {
      setCostTrayCardRef(null);
      setSelected({ kind: "hand", ref, printId });
      setMode({ kind: "candy", candyRef: ref, targetSlot: null, stage2Ref: null });
      return;
    }

    const multiCost = legalActions.filter(
      (a) => a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === ref,
    );
    if (multiCost.length > 0) {
      setMode({ kind: "idle" });
      setSelected({ kind: "hand", ref, printId });
      setCostTrayCardRef(ref);
      setCostTrayDiscards([]);
      return;
    }

    setCostTrayCardRef(null);
    setMode({ kind: "idle" });
    setSelected({ kind: "hand", ref, printId });
    const targets = getValidFieldTargetsForHand(ref, legalActions);
    if (useSheetInspector && targets.size === 0) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };
  return { handleStartRetreat, handleToggleRetreatDiscard, handleSelectHandCard };
}
export type HandHandlers = ReturnType<typeof makeHandHandlers>;
