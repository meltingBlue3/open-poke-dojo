import type { ReactNode } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { ConfirmDialog, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";
import type { BattlePlayerView, ZoneInspectorState } from "./logic/models";
import { BattleCostDiscardTray } from "./BattleCostDiscardTray";
import { BattleMobileSheet } from "./BattleMobileSheet";
import { BattleSettingsModal } from "./BattleSettingsModal";
import { ZoneInspectorModal } from "./ZoneInspectorModal";

export interface BattleAuxModalsProps {
  isMobile: boolean;
  isTouchInput?: boolean;
  sheetEnabled?: boolean;
  isSpectator: boolean;
  sidebarWidth?: number;
  catalog: BattleCatalog;
  selfPlayer: BattlePlayerView;
  logs: readonly BattleLogEntry[];
  logFilter: string;
  onChangeLogFilter: (next: string) => void;
  sidebarTab: "detail" | "log";
  onChangeSidebarTab: (tab: "detail" | "log") => void;
  mobileSheetOpen: boolean;
  onCloseMobileSheet: () => void;
  inspectorEl: ReactNode;
  costTrayCardRef: string | null;
  costTrayDiscards: string[];
  requiredCostDiscards: number;
  matchingCostAction: Action | undefined;
  onToggleCostDiscard: (ref: string) => void;
  onCancelCostTray: () => void;
  onConfirmCostTray: (action: Action) => void;
  zoneModal: ZoneInspectorState | null;
  onCloseZoneModal: () => void;
  system: "settings" | "concede" | null;
  confirmAttack: Action | null;
  legalActions: readonly Action[];
  animationSpeed: "standard" | "fast";
  askAttack: boolean;
  aim: boolean;
  onSetSystem: (next: "settings" | "concede" | null) => void;
  onClearSystemAndAttack: () => void;
  onToggleFastAnim: (fast: boolean) => void;
  onToggleAskAttack: (ask: boolean) => void;
  onToggleAim: (aim: boolean) => void;
  onConcede: () => void;
  onFireAction: (action: Action) => void;
  onZoomCard: (card: CardPresentation) => void;
}

export function BattleAuxModals(props: BattleAuxModalsProps) {
  const isTouchInput = props.isTouchInput ?? props.isMobile;
  const sheetEnabled = props.sheetEnabled ?? props.isMobile;

  return (
    <>
      {sheetEnabled && props.mobileSheetOpen && (
        <BattleMobileSheet
          catalog={props.catalog}
          logs={props.logs}
          logFilter={props.logFilter}
          onChangeLogFilter={props.onChangeLogFilter}
          sidebarTab={props.sidebarTab}
          onChangeSidebarTab={props.onChangeSidebarTab}
          onClose={props.onCloseMobileSheet}
          inspectorEl={props.inspectorEl}
          onZoomCard={props.onZoomCard}
        />
      )}

      {props.costTrayCardRef && props.requiredCostDiscards > 0 && (
        <BattleCostDiscardTray
          isMobile={props.isMobile}
          catalog={props.catalog}
          hand={props.selfPlayer.hand}
          costTrayCardRef={props.costTrayCardRef}
          costTrayDiscards={props.costTrayDiscards}
          requiredCostDiscards={props.requiredCostDiscards}
          matchingCostAction={props.matchingCostAction}
          onToggleCostDiscard={props.onToggleCostDiscard}
          onCancel={props.onCancelCostTray}
          onConfirm={props.onConfirmCostTray}
        />
      )}

      {props.zoneModal && (
        <ZoneInspectorModal
          isMobile={props.isMobile}
          zone={props.zoneModal}
          discard={props.selfPlayer.discard}
          catalog={props.catalog}
          legalActions={props.legalActions}
          onClose={props.onCloseZoneModal}
          onZoomCard={props.onZoomCard}
          onFireAction={props.onFireAction}
        />
      )}

      {props.system === "settings" && (
        <BattleSettingsModal
          animationSpeed={props.animationSpeed}
          askAttack={props.askAttack}
          aim={props.aim}
          showConcede={isTouchInput && !props.isSpectator}
          onToggleFastAnim={props.onToggleFastAnim}
          onToggleAskAttack={props.onToggleAskAttack}
          onToggleAim={props.onToggleAim}
          onRequestConcede={() => props.onSetSystem("concede")}
          onClose={props.onClearSystemAndAttack}
        />
      )}

      {props.system === "concede" && (
        <ConfirmDialog
          tone="danger"
          title="确认投降？"
          description="投降后本局将立即判负，无法撤销。"
          confirmLabel="确认投降"
          confirmTestId="confirm-battle-action"
          onConfirm={() => {
            if (!props.isSpectator) props.onConcede();
            props.onClearSystemAndAttack();
          }}
          onCancel={props.onClearSystemAndAttack}
        />
      )}

      {props.system !== "concede" && props.confirmAttack && (
        <ConfirmDialog
          tone="default"
          title="确认使用招式？"
          confirmLabel="使用招式"
          confirmTestId="confirm-battle-action"
          onConfirm={() => {
            if (props.legalActions.includes(props.confirmAttack!)) {
              props.onFireAction(props.confirmAttack!);
            }
            props.onClearSystemAndAttack();
          }}
          onCancel={props.onClearSystemAndAttack}
        />
      )}
    </>
  );
}
