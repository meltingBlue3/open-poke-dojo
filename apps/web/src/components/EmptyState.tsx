import type { ReactNode } from "react";
import { UiIcon, type UiIconName } from "@open-poke-dojo/ui";

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  variant?: "primary" | "secondary" | "ghost" | undefined;
  icon?: UiIconName | undefined;
  testId?: string | undefined;
  disabled?: boolean | undefined;
}

export interface EmptyStateProps {
  icon?: UiIconName | undefined;
  illustration?: ReactNode | undefined;
  title: string;
  description?: string | undefined;
  actions?: EmptyStateAction[] | undefined;
  compact?: boolean | undefined;
  testId?: string | undefined;
}

export function EmptyState({
  icon = "cards",
  illustration,
  title,
  description,
  actions,
  compact = false,
  testId,
}: EmptyStateProps) {
  return (
    <div className={`empty-state${compact ? " compact" : ""}`} data-testid={testId}>
      <div className="empty-state-visual" aria-hidden="true">
        {illustration ?? (
          <span className="empty-state-icon">
            <UiIcon name={icon} size={compact ? 18 : 24} />
          </span>
        )}
      </div>
      <div className="empty-state-copy">
        <div className="empty-state-title">{title}</div>
        {description && <p className="empty-state-desc">{description}</p>}
      </div>
      {actions && actions.length > 0 && (
        <div className="empty-state-actions">
          {actions.map((action) => {
            const cls =
              action.variant === "secondary"
                ? "btn btn-line"
                : action.variant === "ghost"
                  ? "btn btn-ghost"
                  : "btn btn-y";
            return (
              <button
                key={action.label}
                type="button"
                className={`${cls}${compact ? " btn-sm" : ""}`}
                data-testid={action.testId}
                disabled={action.disabled}
                onClick={action.onClick}
              >
                {action.icon && <UiIcon name={action.icon} size={compact ? 14 : 15} />}
                {action.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
