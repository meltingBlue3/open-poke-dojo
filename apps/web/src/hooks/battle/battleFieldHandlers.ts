import { slotHasContextActions, matchingActions } from "../../components/battle/logic/actions";
import type { BattleUiState } from "./useBattleUiState";
import type { UseBattleInteractionParams } from "./interactionTypes";
import type { BattleLegality, FieldDerivations, HandDerivations } from "./interactionDerivations";
import type { BattleDispatch } from "./battleDispatch";
import type { PromptHandlers } from "./battlePromptHandlers";

export function makeFieldHandlers(
  { isSpectator, useSheetInspector }: UseBattleInteractionParams,
  { mode, selected, setMode, setSelected, setSidebarTab, setMobileSheetOpen }: BattleUiState,
  {
    controlsLocked,
    activeBoardPrompt,
    scriptActions,
    candyEvolveActions,
    legalActions,
  }: BattleLegality,
  { selfPlayer, retreatAnalysis, candyBasicTargets }: FieldDerivations,
  { validFieldTargets }: HandDerivations,
  { fireAction }: BattleDispatch,
  { handleSelfPromptClick, handleOppPromptClick }: PromptHandlers,
) {
  const handleCandyClick = (slot: number) => {
    if (mode.kind !== "candy") return false;
    if (candyBasicTargets.has(slot)) {
      if (mode.stage2Ref) {
        const act = candyEvolveActions.find(
          (a) => a.candy === mode.candyRef && a.target === slot && a.card === mode.stage2Ref,
        );
        if (act) {
          fireAction(act);
          return true;
        }
      }
      setMode({
        kind: "candy",
        candyRef: mode.candyRef,
        targetSlot: slot,
        stage2Ref: null,
      });
    }
    return true;
  };
  const handleSelfFieldClick = (slot: number, printId: string) => {
    if (!selfPlayer) return;
    if (activeBoardPrompt) {
      handleSelfPromptClick(slot, printId);
      return;
    }
    if (mode.kind === "retreat") {
      if (slot > 0 && retreatAnalysis.matchedDiscard !== null) {
        const act = retreatAnalysis.findActionForBenchSlot(slot);
        if (act) fireAction(act);
      }
      return;
    }

    if (mode.kind === "card_action") {
      if (controlsLocked) return;
      const act = matchingActions(scriptActions, mode).find((a) => a.targets?.[0] === slot);
      if (act) fireAction(act);
      return;
    }

    if (handleCandyClick(slot)) return;

    if (selected?.kind === "hand") {
      const actions = validFieldTargets.get(slot);
      if (actions && actions.length > 0) {
        if (actions.length === 1) {
          fireAction(actions[0]!);
        } else {
          setMode({
            kind: "hand_multi_action",
            cardRef: selected.ref,
            targetSlot: slot,
            actions,
          });
        }
        return;
      }
    }

    setSelected({ kind: "field", owner: "self", slot, printId });
    if (slotHasContextActions(slot, isSpectator, selfPlayer, legalActions)) {
      setMode((prev) =>
        prev.kind === "context" && prev.slot === slot
          ? { kind: "idle" }
          : { kind: "context", slot },
      );
    } else {
      setMode({ kind: "idle" });
      if (useSheetInspector) {
        setSidebarTab("detail");
        setMobileSheetOpen(true);
      }
    }
  };
  const handleOppFieldClick = (slot: number, printId: string) => {
    if (handleOppPromptClick(slot)) return;
    setMode({ kind: "idle" });
    setSelected({ kind: "field", owner: "opp", slot, printId });
    if (useSheetInspector) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };
  return { handleSelfFieldClick, handleOppFieldClick };
}
