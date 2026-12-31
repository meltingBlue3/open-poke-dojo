import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "../builder/BuilderSave.module.css";
type Props = {
  options: { id: string; name: string }[];
  selected: string;
  onChange: (id: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
};
export function InviteDeckDialog({ options, selected, onChange, onCancel, onConfirm }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="invite-deck-heading"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div>
        <h3 id="invite-deck-heading">确认出战卡组</h3>
        <label>
          我的卡组
          <select
            className="field-control"
            value={selected}
            onChange={(e) => onChange(e.target.value)}
          >
            {options.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <p>确认后使用所选卡组加入好友房；准备前仍可更换。</p>
        <div className={styles.actions}>
          <button type="button" className="btn btn-line" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-y"
            disabled={!options.some((d) => d.id === selected)}
            onClick={onConfirm}
          >
            确认加入
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
