import { forwardRef, type ButtonHTMLAttributes } from "react";
import styles from "./primitives.module.css";

export type ButtonIntent = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  intent?: ButtonIntent | undefined;
  size?: ButtonSize | undefined;
  fullWidth?: boolean | undefined;
  "data-testid"?: string | undefined;
}

function intentClass(intent: ButtonIntent): string | undefined {
  switch (intent) {
    case "primary":
      return styles.btnIntentPrimary;
    case "secondary":
      return styles.btnIntentSecondary;
    case "ghost":
      return styles.btnIntentGhost;
    case "danger":
      return styles.btnIntentDanger;
  }
}

function sizeClass(size: ButtonSize): string | undefined {
  return size === "sm" ? styles.btnSizeSm : styles.btnSizeMd;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    intent = "secondary",
    size = "md",
    fullWidth = false,
    type = "button",
    className,
    children,
    ...rest
  },
  ref,
) {
  const classes = [
    styles.btn,
    intentClass(intent),
    sizeClass(size),
    fullWidth ? styles.btnFullWidth : undefined,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      ref={ref}
      type={type}
      data-intent={intent}
      data-size={size}
      className={classes}
      {...rest}
    >
      {children}
    </button>
  );
});
