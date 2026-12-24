import { useEffect } from "react";
import type { useBattleGesture } from "../useBattleGesture";
import type { BattleUiState } from "./useBattleUiState";

export function useBattleEscape(
  {
    zoneModal,
    system,
    confirmAttack,
    floatingLogOpen,
    peek,
    costTrayCardRef,
    mode,
    mobileSheetOpen,
    setZoneModal,
    setSystem,
    setConfirmAttack,
    setFloatingLogOpen,
    setPeek,
    setCostTrayCardRef,
    setCostTrayDiscards,
    setMode,
    setSelected,
    setMobileSheetOpen,
  }: BattleUiState,
  gesture: ReturnType<typeof useBattleGesture>,
  zoomOpen: boolean,
) {
  // Escape closes dismissible inspector / sub-modes / popovers (never mandatory engine prompts)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || zoomOpen) return;
      gesture.cancel();
      if (zoneModal) {
        setZoneModal(null);
        return;
      }
      if (system) {
        setSystem(null);
        return;
      }
      if (confirmAttack) {
        setConfirmAttack(null);
        return;
      }
      if (floatingLogOpen) {
        setFloatingLogOpen(false);
        return;
      }
      if (peek) {
        setPeek(false);
        return;
      }
      if (costTrayCardRef) {
        setCostTrayCardRef(null);
        setCostTrayDiscards([]);
      } else if (mode.kind !== "idle") {
        setMode({ kind: "idle" });
        setSelected(null);
      } else if (mobileSheetOpen) {
        setMobileSheetOpen(false);
      } else {
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    zoomOpen,
    zoneModal,
    system,
    confirmAttack,
    floatingLogOpen,
    peek,
    costTrayCardRef,
    mode.kind,
    mobileSheetOpen,
    gesture,
  ]);
}

export function useBattlePeekKeyboard(
  canPeek: boolean,
  zoomOpen: boolean,
  { setPeek }: BattleUiState,
) {
  useEffect(() => {
    if (!canPeek) return;
    const toggle = (event: KeyboardEvent) => {
      if (
        event.key === "Tab" &&
        !event.altKey &&
        !event.ctrlKey &&
        !zoomOpen &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        setPeek((prev) => !prev);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [canPeek, zoomOpen]);
}
