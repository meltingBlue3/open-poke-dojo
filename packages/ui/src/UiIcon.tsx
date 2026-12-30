import type { SVGProps } from "react";
import { UI_ICON_PATHS, type StrokeCommon } from "./uiIconPaths.js";

export type UiIconName =
  | "home"
  | "swords"
  | "cards"
  | "friends"
  | "user"
  | "search"
  | "filter"
  | "close"
  | "check"
  | "edit"
  | "plus"
  | "minus"
  | "copy"
  | "swap"
  | "shuffle"
  | "eye"
  | "eye-off"
  | "chevron-left"
  | "chevron-right"
  | "chevron-up"
  | "chevron-down"
  | "arrow-left"
  | "arrow-right"
  | "more-horizontal"
  | "grid"
  | "list"
  | "alert-circle"
  | "sparkles"
  | "shield"
  | "lock"
  | "unlock"
  | "settings"
  | "history"
  | "palette"
  | "share"
  | "duplicate"
  | "trash"
  | "import"
  | "export"
  | "play"
  | "log"
  | "bot"
  | "wifi"
  | "users"
  | "github"
  | "google"
  | "guest"
  | "sliders"
  | "ban"
  | "anchor"
  | "layers"
  | "bolt"
  | "panel-right-close"
  | "panel-right-open"
  | "flag"
  | "log-out"
  | "clock"
  | "help-circle"
  | "info"
  | "external-link"
  | "wifi-off"
  | "key"
  | "keyboard"
  | "book-open";

export interface UiIconProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  name: UiIconName;
  size?: number;
  strokeWidth?: number;
}

export function UiIcon({ name, size = 18, strokeWidth = 1.9, className, ...rest }: UiIconProps) {
  const common: StrokeCommon = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      {UI_ICON_PATHS[name](common)}
    </svg>
  );
}
