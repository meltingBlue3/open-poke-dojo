import { useRef, useState } from "react";
import { AnchoredPopover, UiIcon } from "@open-poke-dojo/ui";
import { formatShortLabel } from "../../utils/deckHelpers";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderDeckSwitcher({ model }: { model: BuilderModel }) {
  const { decks, deck, isUnsavedDraft, setEditingDeckId, startNewDeckDraft } = model;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-line btn-sm builder-switcher-btn"
        data-testid="builder-deck-switcher"
        aria-label="切换编辑卡组"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <UiIcon name="cards" size={14} />
        <span>切换</span>
        <UiIcon name="chevron-down" size={13} />
      </button>
      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        ariaLabel="快速切换卡组"
        role="menu"
        align="start"
        matchAnchorWidth={false}
        className="dk-action-menu builder-switcher-menu"
        zIndex="var(--z-dropdown)"
      >
        <div className="builder-switcher-list">
          {decks.map((item) => {
            const count = item.cards.reduce((s, c) => s + c.count, 0);
            const selected = !isUnsavedDraft && item.id === deck.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                data-testid={`builder-switch-deck-${item.id}`}
                className={selected ? "dk-menu-item is-selected" : "dk-menu-item"}
                onClick={() => {
                  setOpen(false);
                  setEditingDeckId(item.id);
                }}
              >
                <span className="builder-switcher-item-main">
                  <i
                    className="dk-accent-dot"
                    style={{ backgroundColor: item.accentHex }}
                    aria-hidden="true"
                  />
                  <b>{item.name}</b>
                </span>
                <small>
                  {formatShortLabel(item.format)} · {count}/60
                </small>
              </button>
            );
          })}
        </div>
        {decks.length > 0 && <div className="dk-menu-sep" role="separator" />}
        <button
          type="button"
          role="menuitem"
          className="dk-menu-item builder-switcher-new"
          data-testid="builder-switcher-new-btn"
          onClick={() => {
            setOpen(false);
            startNewDeckDraft(deck.format);
          }}
        >
          <UiIcon name="plus" size={14} />
          新建空白卡组
        </button>
      </AnchoredPopover>
    </>
  );
}
