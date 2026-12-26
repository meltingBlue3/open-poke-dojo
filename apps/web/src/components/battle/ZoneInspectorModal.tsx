import { createPortal } from "react-dom";
import type { Action } from "@open-poke-dojo/engine";
import { actionSource } from "@open-poke-dojo/engine";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
import type { ZoneInspectorState } from "./logic/models";
import { describeActionKind } from "./logic/actions";
import styles from "./ZoneInspectorModal.module.css";

interface ZoneInspectorProps {
  isMobile: boolean;
  zone: ZoneInspectorState;
  discard: number[];
  catalog: BattleCatalog;
  legalActions: readonly Action[];
  onClose: () => void;
  onFireAction: (action: Action) => void;
  onZoomCard: (card: CardPresentation) => void;
}

export function ZoneInspectorModal({
  isMobile,
  zone,
  discard,
  catalog,
  legalActions,
  onClose,
  onFireAction,
  onZoomCard,
}: ZoneInspectorProps) {
  const prints = zone.ownDiscard ? discard : zone.prints;
  const recoveries = new Map(
    (zone.ownDiscard ? legalActions : []).flatMap((a) => {
      if (a.kind !== "card_action") return [];
      const source = actionSource(a.sourceRef);
      return source?.zone === "discard" ? [[source.index, a] as const] : [];
    }),
  );
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={zone.title}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: "var(--z-modal)",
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
            {zone.title} ({prints.length})
          </h3>
          <button
            type="button"
            aria-label={zone.title.endsWith("放逐区") ? "关闭放逐区" : "关闭弃牌堆"}
            onClick={onClose}
            style={{ border: "none", background: "none", cursor: "pointer" }}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>
        {prints.length === 0 ? (
          <p style={{ color: "var(--ink2)", fontSize: 13 }}>该区域暂无卡牌。</p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(5, 1fr)",
              gap: 10,
            }}
          >
            {prints.map((pid, idx) => {
              const card = catalog[pid];
              if (!card) return null;
              const action = recoveries.get(idx);
              return (
                <div key={pid + "-" + idx} className={styles.card}>
                  <CardFace
                    card={card}
                    width="100%"
                    density="compact"
                    onClick={() => onZoomCard(card)}
                  />
                  {action && (
                    <button
                      type="button"
                      className={styles.recover}
                      data-testid={"discard-recovery-" + idx}
                      aria-label={describeActionKind(action.kind) + "：" + card.name}
                      onClick={() => {
                        onClose();
                        onFireAction(action);
                      }}
                    >
                      {describeActionKind(action.kind)}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
