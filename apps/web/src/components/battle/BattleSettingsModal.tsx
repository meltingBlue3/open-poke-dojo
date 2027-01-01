import { Button, ModalDialog, UiIcon } from "@open-poke-dojo/ui";
import styles from "./BattleSettingsModal.module.css";

export interface BattleSettingsModalProps {
  animationSpeed: "standard" | "fast";
  askAttack: boolean;
  aim: boolean;
  showConcede: boolean;
  onToggleFastAnim: (fast: boolean) => void;
  onToggleAskAttack: (ask: boolean) => void;
  onToggleAim: (aim: boolean) => void;
  onRequestConcede: () => void;
  onClose: () => void;
}

export function BattleSettingsModal({
  animationSpeed,
  askAttack,
  aim,
  showConcede,
  onToggleFastAnim,
  onToggleAskAttack,
  onToggleAim,
  onRequestConcede,
  onClose,
}: BattleSettingsModalProps) {
  return (
    <ModalDialog portal size="sm" ariaLabel="对战设置" title="对战设置" onClose={onClose}>
      <div className={styles.list}>
        <label className={styles.row}>
          快速动画
          <input
            type="checkbox"
            checked={animationSpeed === "fast"}
            onChange={(e) => onToggleFastAnim(e.target.checked)}
          />
        </label>
        <label className={styles.row}>
          招式二次确认
          <input
            type="checkbox"
            checked={askAttack}
            onChange={(e) => onToggleAskAttack(e.target.checked)}
          />
        </label>
        <label className={styles.row}>
          拖动瞄准线
          <input type="checkbox" checked={aim} onChange={(e) => onToggleAim(e.target.checked)} />
        </label>
      </div>
      {showConcede && (
        <div className={styles.danger}>
          <Button
            intent="danger"
            fullWidth
            data-testid="settings-concede-btn"
            onClick={onRequestConcede}
          >
            <UiIcon name="flag" size={14} />
            <span>投降</span>
          </Button>
        </div>
      )}
    </ModalDialog>
  );
}
