import { UiIcon } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import type { DeckDetailModel } from "./useLobbyState";
import styles from "./DeckDetailHeader.module.css";

export function DeckDetailHeader({ model }: { model: DeckDetailModel }) {
  const {
    isMobile,
    mode,
    soloPreviewSlot,
    setMobileDrawerOpen,
    inspectedDeck,
    inspectedLegality,
    format,
  } = model;
  return (
    <div className="lobby-detail-header">
      <div className="lobby-detail-header-copy">
        {mode === "solo_mirror" && (
          <div className="lobby-detail-caption">
            {soloPreviewSlot === "A" ? "我方 A" : "对手 B"}
          </div>
        )}
        <div className={styles.titleRow}>
          <div className={`lobby-detail-name ${styles.name}`} title={inspectedDeck.name}>
            {inspectedDeck.name}
          </div>
          {inspectedLegality.legal && (
            <span data-testid="deck-validation-banner" className={`pill pill-ok ${styles.status}`}>
              <UiIcon name="check" size={13} />
              {formatLabel(format)} · 60/60
            </span>
          )}
        </div>
      </div>
      {isMobile && (
        <button
          type="button"
          className="lobby-drawer-close-btn"
          aria-label="关闭卡组详情"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <UiIcon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
