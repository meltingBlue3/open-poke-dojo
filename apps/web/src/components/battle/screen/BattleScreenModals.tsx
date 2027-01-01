import type { CSSProperties, MouseEvent, ReactElement } from "react";
import { createPortal } from "react-dom";
import type { CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { BattleAuxModals } from "../BattleAuxModals";
import { BattlePeekOverlay } from "../BattleBoardZones";
import { BattlePromptModals } from "../../BattlePromptModals";
import { describePeekSummary } from "../logic/promptText";
import { isBoardDirectPrompt } from "../logic/promptTargets";
import type { BattleScreenModel } from "./battleBoardModel";

function zoomPromptCard(
  e: MouseEvent<HTMLDivElement>,
  catalog: BattleCatalog,
  setZoomCard: (card: CardPresentation | null) => void,
) {
  if (e.defaultPrevented) return;
  const target = e.target instanceof Element ? e.target : null;
  const el = target?.closest<HTMLElement>("[data-card-print-id]");
  const card = el ? catalog[el.dataset.cardPrintId ?? ""] : undefined;
  if (!card) return;
  e.preventDefault();
  setZoomCard(card);
}

function BattlePromptsHost({ model, peeking }: { model: BattleScreenModel; peeking: boolean }) {
  const { ui, seat, env, account, isPortraitBoard, catalog, setZoomCard } = model;
  if (ui.controlsLocked) return null;
  const isHandTray = Boolean(
    env.prompt?.kind === "select_cards" && env.prompt.zone === "hand" && !env.prompt.candidates,
  );
  const shouldPortal = Boolean(env.prompt && !isHandTray && !isBoardDirectPrompt(env.prompt));
  const content = (
    <div
      inert={peeking || undefined}
      aria-hidden={peeking || undefined}
      onContextMenu={(e) => zoomPromptCard(e, catalog, setZoomCard)}
      style={
        {
          "--fx-speed": model.fx.speed,
          ...(peeking ? { visibility: "hidden", opacity: 0, pointerEvents: "none" } : undefined),
        } as CSSProperties
      }
    >
      <BattlePromptModals
        seat={seat}
        envelope={env}
        cardBackId={account.cosmetics.cardBackId}
        isMobile={isPortraitBoard}
        animationSpeed={account.settings.animationSpeed}
        boardDirectHandled
        peeking={peeking}
        onTogglePeek={() => ui.setPeek(true)}
        onPeekSummaryChange={ui.setPeekSummary}
        onSubmitDecision={ui.submitDecision}
      />
    </div>
  );
  return shouldPortal && typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}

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
    handleInspectFieldEntity,
    env,
  } = model;
  const peeking = ui.peek && ui.canPeek;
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

      {peeking && (
        <BattlePeekOverlay
          isMobile={isPortraitBoard}
          sidebarWidth={effectiveSidebarWidth}
          hideBar={useSheetInspector && ui.mobileSheetOpen}
          peekSummary={ui.peekSummary}
          fallbackSummary={describePeekSummary(ui.rawPrompt, 0, catalog, env)}
          catalog={catalog}
          onInspectFieldEntity={handleInspectFieldEntity}
          onZoomCard={setZoomCard}
          onRestore={() => ui.setPeek(false)}
        />
      )}

      <BattlePromptsHost model={model} peeking={peeking} />
    </>
  );
}
