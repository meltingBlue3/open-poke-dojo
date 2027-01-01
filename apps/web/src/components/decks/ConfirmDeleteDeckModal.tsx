import { ConfirmDialog } from "@open-poke-dojo/ui";
import styles from "./ConfirmDeleteDeckModal.module.css";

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
  if (!deck) return null;

  return (
    <ConfirmDialog
      portal
      tone="danger"
      title="删除卡组"
      ariaLabel="确认删除卡组"
      confirmLabel="确认删除"
      cancelLabel="取消"
      testId="confirm-delete-deck-modal"
      confirmTestId="confirm-delete-deck-btn"
      onConfirm={onConfirm}
      onCancel={onClose}
      description={
        <div className={styles.content}>
          <p className={styles.desc}>
            确认删除「<strong>{deck.name}</strong>」吗？此操作无法撤销。
          </p>
          {isActive && (
            <p className={styles.warn}>该卡组目前为出战卡组，删除后将自动切换为其余可用卡组。</p>
          )}
        </div>
      }
    />
  );
}
