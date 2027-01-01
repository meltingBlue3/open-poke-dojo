import type { ReactNode } from "react";
import { Button, type ButtonIntent } from "./Button.js";
import styles from "./primitives.module.css";

export interface DecisionActionItem {
  key?: string | undefined;
  label: ReactNode;
  hint?: ReactNode | undefined;
  onClick: () => void;
  disabled?: boolean | undefined;
  testId?: string | undefined;
}

export type DecisionTone = "default" | "danger";
export type DecisionConfirmOrientation = "stack" | "row";
export type DecisionSymmetricLayout = "column" | "grid";

export interface ConfirmDecisionActionsProps {
  mode: "confirm";
  primary: DecisionActionItem;
  secondary: DecisionActionItem;
  tone?: DecisionTone | undefined;
  orientation?: DecisionConfirmOrientation | undefined;
  className?: string | undefined;
  testId?: string | undefined;
}

export interface SymmetricDecisionActionsProps {
  mode: "symmetric";
  options: readonly DecisionActionItem[];
  layout?: DecisionSymmetricLayout | undefined;
  className?: string | undefined;
  testId?: string | undefined;
}

export type DecisionActionsProps = ConfirmDecisionActionsProps | SymmetricDecisionActionsProps;

function hintIntentClass(intent: ButtonIntent): string | undefined {
  switch (intent) {
    case "primary":
      return styles.decisionHintPrimary;
    case "secondary":
      return styles.decisionHintSecondary;
    case "ghost":
      return styles.decisionHintGhost;
    case "danger":
      return styles.decisionHintDanger;
  }
}

function renderActionContent(item: DecisionActionItem, intent: ButtonIntent): ReactNode {
  if (item.hint == null) return item.label;
  const hintClasses = [styles.decisionActionHint, hintIntentClass(intent)]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={styles.decisionActionCopy}>
      <span className={styles.decisionActionLabel}>{item.label}</span>
      <span className={hintClasses}>{item.hint}</span>
    </span>
  );
}

export function DecisionActions(props: DecisionActionsProps) {
  if (props.mode === "confirm") {
    const tone = props.tone ?? "default";
    const orientation = props.orientation ?? "stack";
    const rootClasses = [
      orientation === "row" ? styles.decisionConfirmRow : styles.decisionRoot,
      props.className,
    ]
      .filter(Boolean)
      .join(" ");

    const ordered: readonly {
      item: DecisionActionItem;
      intent: ButtonIntent;
      role: "primary" | "secondary";
    }[] =
      tone === "danger"
        ? [
            { item: props.secondary, intent: "secondary", role: "secondary" },
            { item: props.primary, intent: "danger", role: "primary" },
          ]
        : [
            { item: props.primary, intent: "primary", role: "primary" },
            { item: props.secondary, intent: "ghost", role: "secondary" },
          ];

    return (
      <div
        className={rootClasses}
        data-decision-mode="confirm"
        data-decision-tone={tone}
        data-decision-orientation={orientation}
        data-testid={props.testId}
      >
        {ordered.map(({ item, intent, role }) => (
          <Button
            key={item.key ?? role}
            intent={intent}
            fullWidth
            disabled={item.disabled}
            data-testid={item.testId}
            data-action-intent={intent}
            data-decision-role={role}
            onClick={item.onClick}
          >
            {renderActionContent(item, intent)}
          </Button>
        ))}
      </div>
    );
  }

  const layout = props.layout ?? "column";
  const rootClasses = [
    layout === "grid" ? styles.decisionSymmetricGrid : styles.decisionRoot,
    props.className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rootClasses}
      data-decision-mode="symmetric"
      data-decision-layout={layout}
      data-testid={props.testId}
    >
      {props.options.map((item, idx) => (
        <Button
          key={item.key ?? `option-${idx}`}
          intent="secondary"
          fullWidth
          disabled={item.disabled}
          className={layout === "column" ? styles.decisionOptionLeft : undefined}
          data-testid={item.testId}
          data-action-intent="secondary"
          onClick={item.onClick}
        >
          {renderActionContent(item, "secondary")}
        </Button>
      ))}
    </div>
  );
}
