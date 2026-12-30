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
  discard: string[];
  catalog: BattleCatalog;
  legalActions: readonly Action[];
  onClose: () => void;
  onFireAction: (action: Action) => void;
  onZoomCard: (card: CardPresentation) => void;
}

function summarizeCategories(prints: readonly string[], catalog: BattleCatalog) {
  let pokemon = 0;
  let trainer = 0;
  let energy = 0;
  for (const pid of prints) {
    const cat = catalog[pid]?.category;
    if (cat === "pokemon") pokemon += 1;
    else if (cat === "trainer") trainer += 1;
    else if (cat === "energy") energy += 1;
  }
  return { pokemon, trainer, energy };
}

function resolveGridLayout(count: number, isMobile: boolean) {
  if (count <= 1) return { dialogClass: styles.dialogCompact1, gridClass: styles.cols1 };
  if (count === 2) return { dialogClass: styles.dialogCompact2, gridClass: styles.cols2 };
  if (count === 3) return { dialogClass: styles.dialogCompact3, gridClass: styles.cols3 };
  if (count === 4) {
    return {
      dialogClass: styles.dialogCompact4,
      gridClass: isMobile ? styles.cols3 : styles.cols4,
    };
  }
  return { dialogClass: "", gridClass: isMobile ? styles.cols3 : styles.cols5 };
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
  const counts = summarizeCategories(prints, catalog);
  const { dialogClass, gridClass } = resolveGridLayout(prints.length, isMobile);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={zone.title}
      className={styles.backdrop}
      onClick={onClose}
    >
      <div
        className={`${styles.dialog} ${dialogClass}`.trim()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <div className={styles.headerMain}>
            <div className={styles.titleRow}>
              <h3 className={styles.title}>{zone.title}</h3>
            </div>
            <div className={styles.summaryRow}>
              <span className={styles.totalBadge}>{prints.length} 张</span>
              {counts.pokemon > 0 && (
                <span className={styles.catBadge}>
                  <i className={`${styles.catDot} ${styles.catDotPokemon}`} aria-hidden="true" />
                  宝可梦 {counts.pokemon}
                </span>
              )}
              {counts.trainer > 0 && (
                <span className={styles.catBadge}>
                  <i className={`${styles.catDot} ${styles.catDotTrainer}`} aria-hidden="true" />
                  训练家 {counts.trainer}
                </span>
              )}
              {counts.energy > 0 && (
                <span className={styles.catBadge}>
                  <i className={`${styles.catDot} ${styles.catDotEnergy}`} aria-hidden="true" />
                  能量 {counts.energy}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label={zone.title.endsWith("放逐区") ? "关闭放逐区" : "关闭弃牌堆"}
            onClick={onClose}
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <div className={styles.well}>
          {prints.length === 0 ? (
            <div className={styles.empty}>
              <span className={styles.emptyIcon} aria-hidden="true">
                <UiIcon name="layers" size={18} />
              </span>
              <span>该区域暂无卡牌</span>
            </div>
          ) : (
            <div className={`${styles.grid} ${gridClass}`.trim()}>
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
      </div>
    </div>,
    document.body,
  );
}
