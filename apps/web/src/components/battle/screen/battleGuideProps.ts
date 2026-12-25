import type { BattleScreenModel } from "./battleBoardModel";
import type { BoardGuideBannerProps } from "../overlays/overlayTypes";
export function getGuideBannerProps({
  isPortraitBoard,
  isTouchInput,
  useSheetInspector,
  isSpectator,
  oppSeat,
  oppName,
  env,
  catalog,
  selfPlayer,
  ui,
  activeMatch,
  commandPending,
  setActiveSeat,
}: BattleScreenModel): BoardGuideBannerProps {
  return {
    isMobile: isPortraitBoard,
    isTouchInput,
    useSheetInspector,
    isSpectator,
    oppSeat,
    oppName,
    envelope: env,
    catalog,
    selfPlayer,
    mode: ui.mode,
    selected: ui.selected,
    activePrompt: ui.activeBoardPrompt,
    retreatAnalysis: ui.retreatAnalysis,
    discardPsychicCount: ui.discardPsychicCount,
    validHandTargetCount: ui.validFieldTargets.size,
    allocations: ui.allocations,
    evolveBenchSelected: ui.evolveBenchSelected,
    overflowBenchSelected: ui.overflowBenchSelected,
    otherSeatPending: activeMatch.otherSeatPending,
    commandPending,
    onSetMode: ui.setMode,
    onCancelMode: () => {
      ui.setMode({ kind: "idle" });
      ui.setSelected(null);
    },
    onSubmitDecision: ui.submitDecision,
    onResetAllocations: () => ui.setAllocations((prev) => prev.map(() => 0)),
    onResetOverflowBench: () => ui.setOverflowBenchSelected([]),
    onOpenMobileInspector: () => {
      ui.setSidebarTab("detail");
      ui.setMobileSheetOpen(true);
    },
    onSwitchSeat: setActiveSeat,
  };
}
