import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { BuilderModel } from "./useDeckBuilderState";
import styles from "./BuilderSave.module.css";

export function BuilderLeaveDialog({ model }: { model: BuilderModel }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const excess = model.breakdown.total - 60;
  return createPortal(
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="leave-deck-title"
      aria-describedby="leave-deck-desc"
      onCancel={(event) => {
        event.preventDefault();
        if (!model.saving) model.cancelExit();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !model.saving) model.cancelExit();
      }}
    >
      <div>
        <h3 id="leave-deck-title">保存卡组修改？</h3>
        <p id="leave-deck-desc">
          {excess > 0
            ? "超出 " + excess + " 张，请先将卡组调整至 60 张以内。"
            : !model.deck.name.trim()
              ? "请先填写卡组名称。"
              : "离开后，未保存的修改将丢失。"}
        </p>
        {model.saveError && (
          <p role="alert" className={styles.error}>
            {model.saveError}
          </p>
        )}
        <div className={styles.actions}>
          <button
            className="btn btn-line btn-sm"
            type="button"
            disabled={model.saving}
            onClick={model.cancelExit}
          >
            取消
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            disabled={model.saving}
            onClick={() => model.destination?.()}
          >
            放弃修改
          </button>
          <button
            className="btn btn-navy btn-sm"
            type="button"
            disabled={!model.canSave}
            onClick={() => void model.save()}
          >
            {model.saving ? "保存中…" : "保存并离开"}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
