import { useRef, useState } from "react";
import { AnchoredPopover, UiIcon } from "@open-poke-dojo/ui";
import type { BuilderModel } from "./useDeckBuilderState";

function BuilderSavedDeckMenuItems({
  model,
  confirmClear,
  onArmClear,
  onClose,
}: {
  model: BuilderModel;
  confirmClear: boolean;
  onArmClear: () => void;
  onClose: () => void;
}) {
  const { deck, duplicateDeck, updateDeck, setDeleteConfirmOpen, showToast } = model;
  return (
    <>
      <button
        type="button"
        role="menuitem"
        className="dk-menu-item"
        data-testid="builder-menu-duplicate"
        onClick={() => {
          onClose();
          duplicateDeck(deck.id);
          showToast("已复制卡组副本");
        }}
      >
        <UiIcon name="duplicate" size={14} />
        复制卡组
      </button>
      {deck.cards.length > 0 && (
        <>
          <div className="dk-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className={confirmClear ? "dk-menu-item is-danger" : "dk-menu-item"}
            data-testid={confirmClear ? "builder-menu-clear-confirm" : "builder-menu-clear"}
            onClick={() => {
              if (!confirmClear) {
                onArmClear();
                return;
              }
              updateDeck(deck.id, { cards: [] });
              onClose();
              showToast("已清空当前卡组");
            }}
          >
            <UiIcon name={confirmClear ? "alert-circle" : "ban"} size={14} />
            {confirmClear ? "再次点击确认清空" : "清空全部卡牌"}
          </button>
        </>
      )}
      <div className="dk-menu-sep" role="separator" />
      <button
        type="button"
        role="menuitem"
        className="dk-menu-item is-danger"
        data-testid="builder-menu-delete"
        onClick={() => {
          onClose();
          setDeleteConfirmOpen(true);
        }}
      >
        <UiIcon name="trash" size={14} />
        删除这套卡组
      </button>
    </>
  );
}

export function BuilderMoreMenu({ model }: { model: BuilderModel }) {
  const { deck, isUnsavedDraft, setImportOpen, setExportOpen } = model;
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    setConfirmClear(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="btn btn-line btn-sm dk-more-btn"
        aria-label="更多构筑操作"
        aria-expanded={open}
        data-testid="builder-more-btn"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <UiIcon name="more-horizontal" size={15} />
      </button>
      <AnchoredPopover
        open={open}
        anchorRef={btnRef}
        onClose={close}
        ariaLabel="构筑器更多操作"
        role="menu"
        align="end"
        matchAnchorWidth={false}
        className="dk-action-menu"
        zIndex="var(--z-dropdown)"
      >
        <button
          type="button"
          role="menuitem"
          className="dk-menu-item"
          disabled={deck.cards.length === 0}
          data-testid="builder-menu-export"
          onClick={() => {
            close();
            setExportOpen(true);
          }}
        >
          <UiIcon name="export" size={14} />
          导出代码 / 卡表
        </button>
        <button
          type="button"
          role="menuitem"
          className="dk-menu-item"
          data-testid="builder-menu-import"
          onClick={() => {
            close();
            setImportOpen(true);
          }}
        >
          <UiIcon name="import" size={14} />
          导入新卡组
        </button>
        {!isUnsavedDraft && (
          <BuilderSavedDeckMenuItems
            model={model}
            confirmClear={confirmClear}
            onArmClear={() => setConfirmClear(true)}
            onClose={close}
          />
        )}
      </AnchoredPopover>
    </>
  );
}
