import { useEffect } from "react";
import { UiIcon } from "@open-poke-dojo/ui";
import type { UserDeck } from "../../services/dojoStore";
import { formatLabel } from "../../utils/deckHelpers";

export interface DeckSwitchModalProps {
  open: boolean;
  decks: UserDeck[];
  activeDeckId: string | undefined;
  onSelect: (deckId: string) => void;
  onClose: () => void;
}

export function DeckSwitchModal({
  open,
  decks,
  activeDeckId,
  onSelect,
  onClose,
}: DeckSwitchModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="切换主力出战卡组"
      className="home-switch-shade"
      onClick={onClose}
    >
      <div className="home-switch-card" onClick={(e) => e.stopPropagation()}>
        <div className="home-switch-head">
          <h3>切换主力出战卡组</h3>
          <button
            type="button"
            className="home-switch-close"
            aria-label="关闭切换卡组弹窗"
            onClick={onClose}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>

        <div className="home-switch-list">
          {decks.map((d) => {
            const selected = activeDeckId === d.id;
            const total = d.cards.reduce((sum, item) => sum + item.count, 0);
            return (
              <button
                key={d.id}
                type="button"
                className={`home-switch-item ${selected ? "is-selected" : ""}`}
                onClick={() => {
                  onSelect(d.id);
                  onClose();
                }}
              >
                <div className="home-switch-item-info">
                  <span
                    className="home-switch-dot"
                    style={{ backgroundColor: d.accentHex }}
                    aria-hidden="true"
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="home-switch-name">{d.name}</div>
                    <div className="home-switch-sub">
                      {formatLabel(d.format)} · {total}/60
                    </div>
                  </div>
                </div>
                {selected && <UiIcon name="check" size={18} color="var(--mint-d)" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
