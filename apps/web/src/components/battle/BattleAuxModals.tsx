import {
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { Action } from "@open-poke-dojo/engine";
import { bindHorizontalWheel, CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";
import { BattleLogSection } from "./BattleInspectorPanel";
import type { BattlePlayerView, ZoneInspectorState } from "./logic/models";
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

export function BattleAuxModals({
  isMobile,
  isTouchInput = isMobile,
  sheetEnabled = isMobile,
  isSpectator,
  sidebarWidth: _sidebarWidth = 0,
  catalog,
  selfPlayer,
  logs,
  logFilter,
  onChangeLogFilter,
  sidebarTab,
  onChangeSidebarTab,
  mobileSheetOpen,
  onCloseMobileSheet,
  inspectorEl,
  costTrayCardRef,
  costTrayDiscards,
  requiredCostDiscards,
  matchingCostAction,
  onToggleCostDiscard,
  onCancelCostTray,
  onConfirmCostTray,
  zoneModal,
  onCloseZoneModal,
  system,
  confirmAttack,
  legalActions,
  animationSpeed,
  askAttack,
  aim,
  onSetSystem,
  onClearSystemAndAttack,
  onToggleFastAnim,
  onToggleAskAttack,
  onToggleAim,
  onConcede,
  onFireAction,
  onZoomCard,
}: BattleAuxModalsProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetSwipe = useRef<{
    id: number;
    x: number;
    y: number;
    lastY: number;
    time: number;
    velocity: number;
    active: boolean;
  } | null>(null);
  const blockSheetClick = useRef(false);

  const finishSheetSwipe = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const g = sheetSwipe.current;
    if (!g || g.id !== e.pointerId) return;
    sheetSwipe.current = null;
    if (!g.active) return;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    sheet?.style.removeProperty("transform");
    sheet?.style.removeProperty("transition");
    backdrop?.style.removeProperty("background-color");
    blockSheetClick.current = true;
    if (commit && (e.clientY - g.y > 64 || g.velocity > 0.45)) {
      onCloseMobileSheet();
    }
  };

  const sheetDragProps = {
    onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      blockSheetClick.current = false;
      sheetSwipe.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        lastY: e.clientY,
        time: e.timeStamp,
        velocity: 0,
        active: false,
      };
    },
    onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
      const g = sheetSwipe.current;
      if (!g || g.id !== e.pointerId) return;
      const dy = Math.max(0, e.clientY - g.y);
      if (!g.active) {
        if (Math.abs(e.clientX - g.x) > 10 && Math.abs(e.clientX - g.x) > dy) {
          sheetSwipe.current = null;
          return;
        }
        if (dy < 10) return;
        e.currentTarget.setPointerCapture(g.id);
        g.active = true;
      }
      g.velocity =
        g.velocity * 0.5 + ((e.clientY - g.lastY) / Math.max(8, e.timeStamp - g.time)) * 0.5;
      g.time = e.timeStamp;
      g.lastY = e.clientY;
      const sheet = sheetRef.current;
      const backdrop = backdropRef.current;
      if (sheet) {
        sheet.style.transition = "none";
        sheet.style.transform = `translateY(${dy}px)`;
        if (backdrop) {
          const alpha = 0.5 * Math.max(0, 1 - dy / Math.max(1, sheet.offsetHeight));
          backdrop.style.backgroundColor = `rgba(15, 25, 45, ${alpha})`;
        }
      }
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => finishSheetSwipe(e, true),
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => finishSheetSwipe(e, false),
    onClickCapture(e: ReactMouseEvent<HTMLDivElement>) {
      if (blockSheetClick.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        blockSheetClick.current = false;
      }
    },
  };

  return (
    <>
      {/* Mobile Bottom Sheet / Landscape Touch Side Sheet Drawer */}
      {sheetEnabled && mobileSheetOpen && (
        <div ref={backdropRef} className="mobile-sheet-backdrop" onClick={onCloseMobileSheet}>
          <div
            ref={sheetRef}
            className="mobile-battle-sheet"
            data-testid="mobile-battle-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mobile-sheet-top" {...sheetDragProps}>
              <div className="mobile-sheet-handle" aria-hidden="true" />
              <div className="mobile-sheet-hd">
                <div className="mobile-sheet-tabs">
                  {(["detail", "log"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`mobile-sheet-tab ${sidebarTab === t ? "active" : ""}`.trim()}
                      onClick={() => onChangeSidebarTab(t)}
                    >
                      {t === "detail" ? "卡面与附着" : "对局日志"}
                    </button>
                  ))}
                </div>
                <div className="mobile-sheet-actions">
                  <button
                    type="button"
                    className="mobile-sheet-close"
                    data-testid="mobile-battle-sheet-close"
                    aria-label="关闭操作面板"
                    onClick={onCloseMobileSheet}
                  >
                    <UiIcon name="close" size={18} />
                  </button>
                </div>
              </div>
            </div>
            <div
              className={`mobile-sheet-body ${sidebarTab === "log" ? "is-log" : "is-detail"}`.trim()}
            >
              {sidebarTab === "detail" ? (
                <div className="mobile-sheet-detail">{inspectorEl}</div>
              ) : (
                <div className="mobile-sheet-log">
                  <BattleLogSection
                    logs={logs}
                    filter={logFilter}
                    catalog={catalog}
                    onChangeFilter={onChangeLogFilter}
                    onZoomCard={onZoomCard}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bounded Scrollable Half-Board Strict Cost Discard Tray (pair-play trainers) */}
      {costTrayCardRef && requiredCostDiscards > 0 && (
        <div data-testid="ultra-ball-discard-tray" className="cost-discard-tray">
          <div className={`prompt-hand-tray-hd ${isMobile ? "mobile" : ""}`.trim()}>
            <div className="prompt-hand-tray-title">
              <div className="prompt-hand-tray-heading">
                <span className="prompt-hand-tray-name">
                  选择 {requiredCostDiscards} 张手牌作为代价
                </span>
                <span
                  className={`prompt-hand-tray-count ${matchingCostAction ? "is-ready" : ""}`.trim()}
                >
                  已选 {costTrayDiscards.length} / {requiredCostDiscards}
                </span>
              </div>
            </div>
            <div className="prompt-hd-actions">
              <button
                type="button"
                className="prompt-hand-tray-ghost-btn"
                onClick={onCancelCostTray}
              >
                取消
              </button>
              <button
                type="button"
                className="prompt-primary-btn compact"
                disabled={!matchingCostAction}
                onClick={() => matchingCostAction && onConfirmCostTray(matchingCostAction)}
              >
                确认并发动
              </button>
            </div>
          </div>
          <div className="prompt-hand-tray-scroll-wrap">
            <div
              ref={bindHorizontalWheel}
              className={`prompt-hand-tray-scroll ${isMobile ? "mobile" : ""}`.trim()}
            >
              <div className={`prompt-hand-tray-list ${isMobile ? "mobile" : ""}`.trim()}>
                {(selfPlayer.hand ?? [])
                  .filter((c) => c.ref !== costTrayCardRef)
                  .map((item) => {
                    const card = catalog[item.print];
                    if (!card) return null;
                    const picked = costTrayDiscards.includes(item.ref);
                    return (
                      <div
                        key={item.ref}
                        className={`prompt-hand-tray-item ${isMobile ? "mobile" : ""} ${picked ? "is-picked" : ""}`.trim()}
                      >
                        <CardFace
                          card={card}
                          width="100%"
                          density="compact"
                          selected={picked}
                          onClick={() => onToggleCostDiscard(item.ref)}
                        />
                        {picked && <span className="prompt-picked-badge coral">已选</span>}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}

      {zoneModal && (
        <ZoneInspectorModal
          isMobile={isMobile}
          zone={zoneModal}
          discard={selfPlayer.discard}
          catalog={catalog}
          legalActions={legalActions}
          onClose={onCloseZoneModal}
          onZoomCard={onZoomCard}
          onFireAction={onFireAction}
        />
      )}

      {/* System Settings / Concede / Attack Confirm Dialog */}
      {(system || confirmAttack) && (
        <div className="notice-shade" onClick={onClearSystemAndAttack}>
          <section
            role="dialog"
            aria-modal="true"
            className="card-box battle-system"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="box-hd">
              <h3>
                {system === "settings"
                  ? "对战设置"
                  : system === "concede"
                    ? "确认投降？"
                    : "确认使用招式？"}
              </h3>
              <button
                type="button"
                aria-label="关闭"
                className="ico-btn"
                onClick={onClearSystemAndAttack}
              >
                <UiIcon name="close" />
              </button>
            </div>
            {system === "settings" ? (
              <>
                <label>
                  快速动画
                  <input
                    type="checkbox"
                    checked={animationSpeed === "fast"}
                    onChange={(e) => onToggleFastAnim(e.target.checked)}
                  />
                </label>
                <label>
                  招式二次确认
                  <input
                    type="checkbox"
                    checked={askAttack}
                    onChange={(e) => onToggleAskAttack(e.target.checked)}
                  />
                </label>
                <label>
                  拖动瞄准线
                  <input
                    type="checkbox"
                    checked={aim}
                    onChange={(e) => onToggleAim(e.target.checked)}
                  />
                </label>
                {isTouchInput && !isSpectator && (
                  <div className="battle-system-danger">
                    <button
                      type="button"
                      className="battle-system-concede-btn"
                      data-testid="settings-concede-btn"
                      onClick={() => onSetSystem("concede")}
                    >
                      <UiIcon name="flag" size={14} />
                      <span>投降</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="res-acts">
                <button type="button" className="btn btn-ghost" onClick={onClearSystemAndAttack}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-y"
                  data-testid="confirm-battle-action"
                  onClick={() => {
                    if (system === "concede" && !isSpectator) onConcede();
                    else if (confirmAttack && legalActions.includes(confirmAttack))
                      onFireAction(confirmAttack);
                    onClearSystemAndAttack();
                  }}
                >
                  {system === "concede" ? "确认投降" : "使用招式"}
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
