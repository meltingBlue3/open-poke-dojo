import { useEffect } from "react";
import { shouldExitCardActionMode, matchingActions } from "../../components/battle/logic/actions";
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
  { scriptActions, rawPrompt }: BattleLegality,
) {
  // Reset UI state on seat change; preserve continuous card action mode across obsVersion bumps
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
    setMode((prev) => (prev.kind === "card_action" ? prev : { kind: "idle" }));
  }, [obsVersion]);

  // Automatically exit card action mode once no matching actions remain or prompt shifts (never while commandPending)
  useEffect(() => {
    if (
      shouldExitCardActionMode(
        mode,
        commandPending,
        matchingActions(scriptActions, mode).length,
        Boolean(rawPrompt),
      )
    ) {
      setMode({ kind: "idle" });
    }
  }, [mode, commandPending, scriptActions, rawPrompt]);
}
