import { BattleInspectorPanel } from "../BattleInspectorPanel";
import type { BattleScreenModel } from "./battleBoardModel";

export function renderInspector({
  ui,
  useSheetInspector,
  isSpectator,
  seat,
  view,
  selfPlayer,
  oppPlayer,
  catalog,
  isMyTurn,
  setZoomCard,
}: BattleScreenModel) {
  const selectedHand = ui.selected?.kind === "hand" ? ui.selected : null;
  return (
    <BattleInspectorPanel
      isMobile={useSheetInspector}
      isSpectator={isSpectator}
      seat={seat}
      view={view}
      selfPlayer={selfPlayer}
      oppPlayer={oppPlayer}
      catalog={catalog}
      legalActions={ui.legalActions}
      isMyTurn={isMyTurn}
      selected={ui.selected}
      hoverPrint={ui.drag ? null : ui.hoverPrint}
      validFieldTargets={ui.validFieldTargets}
      candyEvolveForSelected={Boolean(
        selectedHand && ui.candyEvolveActions.some((a) => a.candy === selectedHand.ref),
      )}
      multiCardTrainerActions={ui.multiCardTrainerActions}
      onFireAction={ui.fireAction}
      onOpenCostTray={(ref) => {
        ui.setCostTrayCardRef(ref);
        ui.setCostTrayDiscards([]);
      }}
      onZoomCard={setZoomCard}
    />
  );
}
