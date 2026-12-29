import { UiIcon } from "@open-poke-dojo/ui";
import type { UserDeck } from "../../services/dojoStore";
import styles from "./LobbyEditButton.module.css";

export function LobbyEditButton({
  deck,
  onEdit,
  compact = false,
}: {
  deck: UserDeck;
  onEdit: (id: string) => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      className={`btn btn-line ${styles.edit}`}
      aria-label={`编辑卡组「${deck.name}」`}
      title="编辑卡组"
      data-testid={compact ? "lobby-mobile-edit-btn" : "lobby-edit-btn"}
      onClick={() => onEdit(deck.id)}
    >
      <UiIcon name="edit" size={compact ? 17 : 20} />
    </button>
  );
}
