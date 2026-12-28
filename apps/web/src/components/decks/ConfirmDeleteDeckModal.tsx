import { useEffect } from "react";
import { UiIcon } from "@open-poke-dojo/ui";

export function ConfirmDeleteDeckModal({
  deck,
  isActive,
  onConfirm,
  onClose,
}: {
  deck: { id: string; name: string } | null;
  isActive: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!deck) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deck, onClose]);

  if (!deck) return null;

  return (
    <div
      className="notice-shade deck-modal-shade"
      onClick={onClose}
      data-testid="confirm-delete-deck-modal"
    >
      <section
        className="card-box deck-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="确认删除卡组"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="box-hd">
          <h3 style={{ margin: 0 }}>删除卡组</h3>
          <button type="button" className="ico-btn" aria-label="取消删除" onClick={onClose}>
            <UiIcon name="close" />
          </button>
        </div>
        <p className="deck-modal-desc">
          确认删除「<strong>{deck.name}</strong>」吗？此操作无法撤销。
        </p>
        {isActive && (
          <p className="deck-modal-warn">该卡组目前为出战卡组，删除后将自动切换为其余可用卡组。</p>
        )}
        <div className="deck-modal-actions">
          <button type="button" className="btn btn-line btn-sm" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-pri btn-sm"
            data-testid="confirm-delete-deck-btn"
            onClick={onConfirm}
          >
            <UiIcon name="trash" size={14} />
            确认删除
          </button>
        </div>
      </section>
    </div>
  );
}
