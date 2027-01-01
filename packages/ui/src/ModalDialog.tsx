import { useEffect, useId, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { UiIcon } from "./UiIcon.js";
import styles from "./primitives.module.css";

const openModalStack: string[] = [];

export type ModalSize = "sm" | "md" | "lg";
export type ModalScrimTone = "default" | "light";

export interface ModalDialogProps {
  open?: boolean | undefined;
  ariaLabel: string;
  title?: ReactNode | undefined;
  subtitle?: ReactNode | undefined;
  headerActions?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  size?: ModalSize | undefined;
  scrimTone?: ModalScrimTone | undefined;
  onClose?: (() => void) | undefined;
  closeOnBackdrop?: boolean | undefined;
  closeLabel?: string | undefined;
  showCloseButton?: boolean | undefined;
  dialogRef?: RefObject<HTMLDivElement | null> | undefined;
  portal?: boolean | undefined;
  testId?: string | undefined;
  cardClassName?: string | undefined;
  scrimClassName?: string | undefined;
  children: ReactNode;
}

function sizeClass(size: ModalSize): string | undefined {
  switch (size) {
    case "sm":
      return styles.modalSizeSm;
    case "md":
      return styles.modalSizeMd;
    case "lg":
      return styles.modalSizeLg;
  }
}

function cx(...parts: readonly (string | false | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

function useEscapeClose(open: boolean, onClose: (() => void) | undefined) {
  const instanceId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hasClose = Boolean(onClose);

  useEffect(() => {
    if (!open || !hasClose) return;
    openModalStack.push(instanceId);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Escape") return;
      if (openModalStack[openModalStack.length - 1] !== instanceId) return;
      event.preventDefault();
      onCloseRef.current?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      const idx = openModalStack.lastIndexOf(instanceId);
      if (idx >= 0) openModalStack.splice(idx, 1);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, hasClose, instanceId]);

  return onCloseRef;
}

interface ModalHeaderProps {
  title?: ReactNode | undefined;
  subtitle?: ReactNode | undefined;
  headerActions?: ReactNode | undefined;
  showClose: boolean;
  closeLabel: string;
  onClose: () => void;
}

function ModalHeader({
  title,
  subtitle,
  headerActions,
  showClose,
  closeLabel,
  onClose,
}: ModalHeaderProps) {
  const hasCopy = title != null || subtitle != null;
  const hasActions = headerActions != null || showClose;
  if (!hasCopy && !hasActions) return null;

  return (
    <div className={styles.modalHeader}>
      {hasCopy && (
        <div className={styles.modalHeaderCopy}>
          {title != null && <h2 className={styles.modalTitle}>{title}</h2>}
          {subtitle != null && <div className={styles.modalSubtitle}>{subtitle}</div>}
        </div>
      )}
      {hasActions && (
        <div className={styles.modalHeaderActions}>
          {headerActions}
          {showClose && (
            <button
              type="button"
              className={styles.modalCloseBtn}
              aria-label={closeLabel}
              onClick={onClose}
            >
              <UiIcon name="close" size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function hasRenderableBody(children: ReactNode): boolean {
  return children !== null && children !== undefined && children !== false;
}

function shouldRenderHeader(props: ModalDialogProps, showClose: boolean): boolean {
  return props.title != null || props.subtitle != null || props.headerActions != null || showClose;
}

export function ModalDialog(props: ModalDialogProps) {
  const open = props.open ?? true;
  const size = props.size ?? "md";
  const scrimTone = props.scrimTone ?? "default";
  const closeOnBackdrop = props.closeOnBackdrop ?? true;
  const closeLabel = props.closeLabel ?? "关闭";
  const portal = props.portal ?? false;
  const onCloseRef = useEscapeClose(open, props.onClose);

  if (!open) return null;

  const hasClose = Boolean(props.onClose);
  const renderCloseButton = hasClose && (props.showCloseButton ?? true);
  const hasHeader = shouldRenderHeader(props, renderCloseButton);
  const hasBody = hasRenderableBody(props.children);
  const hasFooter = props.footer != null;

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (hasClose && closeOnBackdrop && event.target === event.currentTarget) {
      onCloseRef.current?.();
    }
  };

  const dialog = (
    <div
      data-scrim={scrimTone}
      className={cx(
        styles.modalScrim,
        scrimTone === "light" && styles.modalScrimLight,
        props.scrimClassName,
      )}
      onClick={handleBackdropClick}
    >
      <div
        ref={props.dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={props.ariaLabel}
        tabIndex={-1}
        data-testid={props.testId}
        data-modal-size={size}
        className={cx(styles.modalCard, sizeClass(size), props.cardClassName)}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalHeader
          title={props.title}
          subtitle={props.subtitle}
          headerActions={props.headerActions}
          showClose={renderCloseButton}
          closeLabel={closeLabel}
          onClose={() => onCloseRef.current?.()}
        />
        {hasBody && (
          <div
            className={cx(
              styles.modalBody,
              hasHeader && styles.modalBodyWithHeader,
              hasFooter && styles.modalBodyWithFooter,
            )}
          >
            {props.children}
          </div>
        )}
        {hasFooter && <div className={styles.modalFooter}>{props.footer}</div>}
      </div>
    </div>
  );

  if (portal && typeof document !== "undefined" && document.body) {
    return createPortal(dialog, document.body);
  }
  return dialog;
}
