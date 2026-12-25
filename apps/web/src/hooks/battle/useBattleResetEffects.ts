import { useEffect } from "react";
import { shouldExitEmbraceMode } from "../../components/battle/logic/actions";
import type { BattleUiState } from "./useBattleUiState";
import type { UseBattleInteractionParams } from "./interactionTypes";
import type { BattleLegality } from "./interactionDerivations";

export function useBattleResetEffects(
  { seat, commandPending }: UseBattleInteractionParams,
  obsVersion: number,
  {
    mode,
    setSelected,
    setMode,
    setHoverPrint,
    setMobileSheetOpen,
    setPeek,
    setConfirmAttack,
    setSystem,
    setCostTrayCardRef,
    setCostTrayDiscards,
  }: BattleUiState,
  { embraceActions, rawPrompt }: BattleLegality,
) {
  // Reset UI state on seat change; preserve continuous Embrace mode across obsVersion bumps
  useEffect(() => {
    setSelected(null);
    setMode({ kind: "idle" });
    setHoverPrint(null);
    setMobileSheetOpen(false);
    setPeek(false);
    setConfirmAttack(null);
    setSystem(null);
    setCostTrayCardRef(null);
    setCostTrayDiscards([]);
  }, [seat]);

  useEffect(() => {
    setSelected(null);
    setHoverPrint(null);
    setMobileSheetOpen(false);
    setPeek(false);
    setConfirmAttack(null);
    setSystem(null);
    setCostTrayCardRef(null);
    setCostTrayDiscards([]);
    setMode((prev) => (prev.kind === "embrace" ? prev : { kind: "idle" }));
  }, [obsVersion]);

  // Automatically exit Embrace mode once no embrace actions remain or prompt shifts (never while commandPending)
  useEffect(() => {
    if (shouldExitEmbraceMode(mode, commandPending, embraceActions.length, Boolean(rawPrompt))) {
      setMode({ kind: "idle" });
    }
  }, [mode, commandPending, embraceActions.length, rawPrompt]);
}
