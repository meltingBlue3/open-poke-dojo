import type { ReactNode } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";
import { BattleLogSection } from "./BattleInspectorPanel";
import type { BattlePlayerView } from "./battleTypes";

export interface BattleAuxModalsProps {
  isMobile: boolean;
  isSpectator: boolean;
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
  zoneModal: { title: string; prints: number[] } | null;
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
  isSpectator,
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
  return (
    <>
      {/* Mobile Bottom Sheet Drawer */}
      {isMobile && mobileSheetOpen && (
        <div
          onClick={onCloseMobileSheet}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 75,
            backgroundColor: "rgba(15,25,45,0.5)",
            display: "flex",
            alignItems: "flex-end",
          }}
        >
          <div
            data-testid="mobile-battle-sheet"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxHeight: "76vh",
              backgroundColor: "var(--surface)",
              borderRadius: "20px 20px 0 0",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 16px",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <div style={{ display: "flex", gap: 8 }}>
                {(["detail", "log"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onChangeSidebarTab(t)}
                    style={{
                      border: "none",
                      borderRadius: 8,
                      padding: "5px 10px",
                      backgroundColor: sidebarTab === t ? "var(--navy)" : "var(--surface2)",
                      color: sidebarTab === t ? "#ffffff" : "var(--ink2)",
                      fontSize: 12.5,
                      fontWeight: 800,
                    }}
                  >
                    {t === "detail" ? "卡面与附着" : "对局日志"}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {!isSpectator && (
                  <button
                    type="button"
                    onClick={() => onSetSystem("concede")}
                    style={{
                      border: "none",
                      background: "none",
                      color: "var(--coral-d)",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    结算
                  </button>
                )}
                <button
                  type="button"
                  data-testid="mobile-battle-sheet-close"
                  aria-label="关闭操作面板"
                  onClick={onCloseMobileSheet}
                  style={{ border: "none", background: "none", color: "var(--ink2)" }}
                >
                  <UiIcon name="close" size={18} />
                </button>
              </div>
            </div>
            <div style={{ padding: 14, overflowY: "auto" }}>
              {sidebarTab === "detail" ? (
                inspectorEl
              ) : (
                <div className="table-log">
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
        <div
          data-testid="ultra-ball-discard-tray"
          style={{
            position: "fixed",
            left: 0,
            right: isMobile ? 0 : 320,
            bottom: 0,
            maxHeight: "min(48vh, 340px)",
            zIndex: 80,
            backgroundColor: "rgba(27, 42, 74, 0.94)",
            backdropFilter: "blur(10px)",
            color: "#ffffff",
            borderRadius: "20px 20px 0 0",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: isMobile ? "10px 12px" : "12px 20px",
              borderBottom: "1px solid rgba(255,255,255,0.14)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 800 }}>
              选择 {requiredCostDiscards} 张手牌作为代价（{costTrayDiscards.length}/
              {requiredCostDiscards}）
            </span>
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                onClick={onCancelCostTray}
                style={{
                  border: "1px solid rgba(255,255,255,0.28)",
                  borderRadius: 9,
                  padding: "6px 12px",
                  backgroundColor: "transparent",
                  color: "#ffffff",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={!matchingCostAction}
                onClick={() => matchingCostAction && onConfirmCostTray(matchingCostAction)}
                style={{
                  border: "none",
                  borderRadius: 9,
                  padding: "6px 14px",
                  backgroundColor: matchingCostAction ? "var(--yellow)" : "rgba(255,255,255,0.2)",
                  color: matchingCostAction ? "var(--navy)" : "rgba(255,255,255,0.5)",
                  fontSize: 12.5,
                  fontWeight: 900,
                  cursor: matchingCostAction ? "pointer" : "not-allowed",
                }}
              >
                确认并发动
              </button>
            </div>
          </div>
          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowX: isMobile ? "hidden" : "auto",
              overflowY: isMobile ? "auto" : "hidden",
              padding: isMobile ? "10px 12px 14px" : "12px 20px 16px",
            }}
          >
            <div
              style={
                isMobile
                  ? { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }
                  : {
                      display: "flex",
                      flexWrap: "nowrap",
                      gap: 10,
                      width: "max-content",
                      margin: "0 auto",
                    }
              }
            >
              {(selfPlayer.hand ?? [])
                .filter((c) => c.ref !== costTrayCardRef)
                .map((item) => {
                  const card = catalog[item.print];
                  if (!card) return null;
                  const picked = costTrayDiscards.includes(item.ref);
                  return (
                    <div
                      key={item.ref}
                      style={{
                        position: "relative",
                        width: isMobile ? "100%" : 100,
                        flexShrink: 0,
                      }}
                    >
                      <CardFace
                        card={card}
                        width="100%"
                        density="compact"
                        selected={picked}
                        onClick={() => onToggleCostDiscard(item.ref)}
                      />
                      {picked && (
                        <span
                          style={{
                            position: "absolute",
                            top: 4,
                            right: 4,
                            backgroundColor: "var(--coral)",
                            color: "#ffffff",
                            fontSize: 10,
                            fontWeight: 800,
                            padding: "1px 6px",
                            borderRadius: 999,
                          }}
                        >
                          已选
                        </span>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Discard / Lost Zone Inspector Modal */}
      {zoneModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoneModal.title}
          onClick={onCloseZoneModal}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 88,
            backgroundColor: "rgba(15,25,45,0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(94vw, 640px)",
              maxHeight: "82vh",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 18,
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 14,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                {zoneModal.title} ({zoneModal.prints.length})
              </h3>
              <button
                type="button"
                aria-label={zoneModal.title.endsWith("放逐区") ? "关闭放逐区" : "关闭弃牌堆"}
                onClick={onCloseZoneModal}
                style={{ border: "none", background: "none", cursor: "pointer" }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            {zoneModal.prints.length === 0 ? (
              <p style={{ color: "var(--ink2)", fontSize: 13 }}>该区域暂无卡牌。</p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(5, 1fr)",
                  gap: 10,
                }}
              >
                {zoneModal.prints.map((pid, idx) => {
                  const card = catalog[pid];
                  if (!card) return null;
                  return (
                    <CardFace
                      key={`${pid}-${idx}`}
                      card={card}
                      width="100%"
                      density="compact"
                      onClick={() => onZoomCard(card)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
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
                    ? "确认结束并结算？"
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
