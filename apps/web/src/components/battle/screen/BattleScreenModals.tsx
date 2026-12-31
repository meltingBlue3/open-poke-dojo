import type { CSSProperties, ReactElement } from "react";
import { createPortal } from "react-dom";
import { BattleAuxModals } from "../BattleAuxModals";
import { BattlePeekOverlay } from "../BattleBoardZones";
import { BattlePromptModals } from "../../BattlePromptModals";
import { describePeekSummary } from "../logic/promptText";
import { isPrizePrompt } from "../logic/promptTargets";
import type { BattleScreenModel } from "./battleBoardModel";

export function BattleScreenModals({
  model,
  inspectorEl,
}: {
  model: BattleScreenModel;
  inspectorEl: ReactElement;
}) {
  const {
    isPortraitBoard,
    isTouchInput,
    useSheetInspector,
    isSpectator,
    effectiveSidebarWidth,
    catalog,
    selfPlayer,
    activeMatch,
    ui,
    account,
    updateSettings,
    concedeMatch,
    setZoomCard,
    seat,
    env,
  } = model;
  const prize = isPrizePrompt(env.prompt, env.view.promptMeta);
  const prompts = !ui.controlsLocked && (
    <div hidden={ui.peek && ui.canPeek} style={{ "--fx-speed": model.fx.speed } as CSSProperties}>
      <BattlePromptModals
        seat={seat}
        envelope={env}
        cardBackId={account.cosmetics.cardBackId}
        isMobile={isPortraitBoard}
        animationSpeed={account.settings.animationSpeed}
        boardDirectHandled
        onTogglePeek={() => ui.setPeek(true)}
        onPeekSummaryChange={ui.setPeekSummary}
        onSubmitDecision={ui.submitDecision}
      />
    </div>
  );
  return (
    <>
      <BattleAuxModals
        isMobile={isPortraitBoard}
        isTouchInput={isTouchInput}
        sheetEnabled={useSheetInspector}
        isSpectator={isSpectator}
        sidebarWidth={effectiveSidebarWidth}
        catalog={catalog}
        selfPlayer={selfPlayer}
        logs={activeMatch.logs}
        logFilter={ui.logFilter}
        onChangeLogFilter={ui.setLogFilter}
        sidebarTab={ui.sidebarTab}
        onChangeSidebarTab={ui.setSidebarTab}
        mobileSheetOpen={ui.mobileSheetOpen}
        onCloseMobileSheet={() => ui.setMobileSheetOpen(false)}
        inspectorEl={inspectorEl}
        costTrayCardRef={ui.costTrayCardRef}
        costTrayDiscards={ui.costTrayDiscards}
        requiredCostDiscards={ui.requiredCostDiscards}
        matchingCostAction={ui.matchingCostAction}
        onToggleCostDiscard={(ref) =>
          ui.setCostTrayDiscards((prev) =>
            prev.includes(ref)
              ? prev.filter((x) => x !== ref)
              : prev.length < ui.requiredCostDiscards
                ? [...prev, ref]
                : prev,
          )
        }
        onCancelCostTray={() => {
          ui.setCostTrayCardRef(null);
          ui.setCostTrayDiscards([]);
        }}
        onConfirmCostTray={(action) => {
          ui.fireAction(action);
          ui.setCostTrayCardRef(null);
          ui.setCostTrayDiscards([]);
        }}
        zoneModal={ui.zoneModal}
        onCloseZoneModal={() => ui.setZoneModal(null)}
        system={ui.system}
        confirmAttack={ui.confirmAttack}
        legalActions={ui.legalActions}
        animationSpeed={account.settings.animationSpeed}
        askAttack={ui.askAttack}
        aim={ui.aim}
        onSetSystem={ui.setSystem}
        onClearSystemAndAttack={() => {
          ui.setSystem(null);
          ui.setConfirmAttack(null);
        }}
        onToggleFastAnim={(fast) => updateSettings({ animationSpeed: fast ? "fast" : "standard" })}
        onToggleAskAttack={ui.setAskAttack}
        onToggleAim={ui.setAim}
        onConcede={concedeMatch}
        onFireAction={ui.fireAction}
        onZoomCard={setZoomCard}
      />

      {ui.peek && ui.canPeek && (
        <BattlePeekOverlay
          isMobile={isPortraitBoard}
          sidebarWidth={effectiveSidebarWidth}
          peekSummary={ui.peekSummary}
          fallbackSummary={describePeekSummary(ui.rawPrompt, 0, catalog, env)}
          catalog={catalog}
          onZoomCard={setZoomCard}
          onRestore={() => ui.setPeek(false)}
        />
      )}

      {prize && typeof document !== "undefined" ? createPortal(prompts, document.body) : prompts}
    </>
  );
}
