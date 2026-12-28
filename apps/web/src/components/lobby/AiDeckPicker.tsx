import { useId, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredPopover, EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import type { Format } from "@open-poke-dojo/cards/client";
import type { UserDeck } from "../../services/dojoStore";
import { checkDeckForPlay, formatShortLabel, getDeckBreakdown } from "../../utils/deckHelpers";

export interface AiDeckPickerProps {
  decks: UserDeck[];
  format: Format;
  selectedDeckId: string | undefined;
  onSelect: (deckId: string) => void;
}

function deckStatus(deck: UserDeck, format: Format): { label: string; legal: boolean } {
  const total = deck.cards.reduce((sum, item) => sum + item.count, 0);
  const leg = checkDeckForPlay(deck, format);
  if (leg.legal) return { label: "合法", legal: true };
  if (deck.format !== format) return { label: formatShortLabel(deck.format), legal: false };
  if (total < 60) return { label: "草稿", legal: false };
  return { label: "需调整", legal: false };
}

function deckAttrCode(deck: UserDeck): number {
  const info = getDeckBreakdown(deck.cards, deck.format);
  return info.total > 0 ? (info.coverCards[0]?.attribute ?? 11) : 11;
}

export function AiDeckPicker({ decks, format, selectedDeckId, onSelect }: AiDeckPickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selectedDeck = decks.find((d) => d.id === selectedDeckId) ?? decks[0] ?? null;
  const selectedTotal = selectedDeck
    ? selectedDeck.cards.reduce((sum, item) => sum + item.count, 0)
    : 0;
  const selectedStatus = selectedDeck ? deckStatus(selectedDeck, format) : null;

  const handleListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (!items.length) return;
    const idx = items.indexOf(event.target as HTMLButtonElement);
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : event.key === "ArrowDown"
            ? Math.min(idx + 1, items.length - 1)
            : Math.max(0, idx - 1);
    items[next]?.focus();
  };

  return (
    <div className="ai-deck-field">
      <span className="ai-deck-field-label">AI 使用卡组</span>
      <button
        ref={triggerRef}
        type="button"
        className="ai-deck-trigger"
        data-testid="ai-deck-picker-trigger"
        aria-label="选择 AI 使用卡组"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {selectedDeck && <EnergyIcon code={deckAttrCode(selectedDeck)} size={20} />}
        <span className="ai-deck-trigger-copy">
          <b>{selectedDeck ? selectedDeck.name : "暂无可选卡组"}</b>
          {selectedDeck && selectedStatus && (
            <span>
              {selectedTotal}/60 · {formatShortLabel(selectedDeck.format)}
              {!selectedStatus.legal ? ` · ${selectedStatus.label}` : ""}
            </span>
          )}
        </span>
        <UiIcon name="chevron-down" size={16} className="ai-deck-chevron" />
      </button>

      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        id={listId}
        role="listbox"
        ariaLabel="选择 AI 使用卡组"
        data-testid="ai-deck-picker-panel"
        matchAnchorWidth
        offset={5}
        zIndex="var(--z-dropdown)"
        className="ai-deck-popover"
        onKeyDown={handleListKeyDown}
      >
        <div ref={listRef}>
          {decks.map((deck) => {
            const total = deck.cards.reduce((sum, item) => sum + item.count, 0);
            const status = deckStatus(deck, format);
            const isSelected = deck.id === selectedDeck?.id;
            return (
              <button
                key={deck.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`ai-deck-option-${deck.id}`}
                className={`ai-deck-option ${isSelected ? "is-selected" : ""}`}
                onClick={() => {
                  onSelect(deck.id);
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                <EnergyIcon code={deckAttrCode(deck)} size={20} />
                <span className="ai-deck-option-copy">
                  <b title={deck.name}>{deck.name}</b>
                  <span className="ai-deck-option-meta">
                    <span>{total}/60</span>
                    <span>{formatShortLabel(deck.format)}</span>
                    <span className={status.legal ? "pill pill-ok" : "pill pill-err"}>
                      {status.label}
                    </span>
                  </span>
                </span>
                {isSelected && <UiIcon name="check" size={16} color="var(--blue)" />}
              </button>
            );
          })}
        </div>
      </AnchoredPopover>
    </div>
  );
}
