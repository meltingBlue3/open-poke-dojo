import type { ReactNode } from "react";
import { Button } from "./Button.js";
import { ModalDialog } from "./ModalDialog.js";
import { UiIcon } from "./UiIcon.js";
import styles from "./primitives.module.css";

export type ConfirmTone = "default" | "danger";

export interface ConfirmDialogProps {
  open?: boolean | undefined;
  title: ReactNode;
  description?: ReactNode | undefined;
  ariaLabel?: string | undefined;
  confirmLabel: string;
  cancelLabel?: string | undefined;
  tone?: ConfirmTone | undefined;
  onConfirm: () => void;
  onCancel: () => void;
  confirmTestId?: string | undefined;
  cancelTestId?: string | undefined;
  testId?: string | undefined;
  confirmDisabled?: boolean | undefined;
  portal?: boolean | undefined;
}

export function ConfirmDialog({
  open = true,
  title,
  description,
  ariaLabel,
  confirmLabel,
  cancelLabel = "取消",
  tone = "default",
  onConfirm,
  onCancel,
  confirmTestId,
  cancelTestId,
  testId,
  confirmDisabled = false,
  portal = false,
}: ConfirmDialogProps) {
  const isDanger = tone === "danger";
  const resolvedAriaLabel = ariaLabel ?? (typeof title === "string" ? title : confirmLabel);

  const renderedTitle = isDanger ? (
    <span className={styles.confirmTitleRow}>
      <span className={styles.confirmDangerBadge} aria-hidden="true">
        <UiIcon name="alert-circle" size={16} />
      </span>
      <span>{title}</span>
    </span>
  ) : (
    title
  );

  const footer = (
    <div className={styles.confirmActions} data-confirm-tone={tone}>
      <Button
        intent={isDanger ? "secondary" : "ghost"}
        fullWidth
        data-testid={cancelTestId}
        onClick={onCancel}
      >
        {cancelLabel}
      </Button>
      <Button
        intent={isDanger ? "danger" : "primary"}
        fullWidth
        disabled={confirmDisabled}
        data-testid={confirmTestId}
        onClick={onConfirm}
      >
        {confirmLabel}
      </Button>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      size="sm"
      ariaLabel={resolvedAriaLabel}
      title={renderedTitle}
      footer={footer}
      onClose={onCancel}
      showCloseButton
      portal={portal}
      testId={testId}
    >
      {description != null ? <div className={styles.confirmDescription}>{description}</div> : null}
    </ModalDialog>
  );
}
