import type { SVGProps } from "react";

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
  | "arrow-right"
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
  | "clock";

export interface UiIconProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  name: UiIconName;
  size?: number;
  strokeWidth?: number;
}

export function UiIcon({ name, size = 18, strokeWidth = 1.9, className, ...rest }: UiIconProps) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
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
      {name === "home" && (
        <path
          {...common}
          d="M3.5 10.5L12 3.5L20.5 10.5V19.5A1 1 0 0 1 19.5 20.5H14.5V14.5H9.5V20.5H4.5A1 1 0 0 1 3.5 19.5V10.5Z"
        />
      )}
      {name === "swords" && (
        <>
          <path {...common} d="M14.5 17.5L3.5 6.5V3.5H6.5L17.5 14.5" />
          <path {...common} d="M13 19L19 13M16 16L20 20M19 21L21 19" />
          <path {...common} d="M12 9L17.5 3.5H20.5V6.5L15 12" />
          <path {...common} d="M9 12L6.5 14.5M12 15L9.5 17.5" />
          <path {...common} d="M5 13L11 19M8 16L4 20M3 19L5 21" />
        </>
      )}
      {name === "cards" && (
        <>
          <rect {...common} x="6" y="4" width="12" height="16" rx="2" />
          <path {...common} d="M3.5 7.5V17.5A2 2 0 0 0 5.5 19.5H14.5" />
        </>
      )}
      {name === "friends" && (
        <>
          <circle {...common} cx="9" cy="8.5" r="3" />
          <path {...common} d="M3.5 18.5C3.5 15.6 5.9 13.8 9 13.8C12.1 13.8 14.5 15.6 14.5 18.5" />
          <circle {...common} cx="16.5" cy="9.5" r="2.3" />
          <path {...common} d="M15.8 14.2C18.3 14.4 20.5 15.8 20.5 18.5" />
        </>
      )}
      {name === "user" && (
        <>
          <circle {...common} cx="12" cy="8.5" r="3.5" />
          <path {...common} d="M5 19.5C5 16.1 8.1 14 12 14C15.9 14 19 16.1 19 19.5" />
        </>
      )}
      {name === "search" && (
        <>
          <circle {...common} cx="10.8" cy="10.8" r="6.2" />
          <path {...common} d="M15.5 15.5L20 20" />
        </>
      )}
      {name === "filter" && <path {...common} d="M4 5.5H20L14 12.4V18.2L10 19.8V12.4L4 5.5Z" />}
      {name === "close" && <path {...common} d="M6 6L18 18M18 6L6 18" />}
      {name === "check" && <path {...common} d="M5 12.5L9.8 17.2L19 7.5" />}
      {name === "plus" && <path {...common} d="M12 5V19M5 12H19" />}
      {name === "minus" && <path {...common} d="M5 12H19" />}
      {name === "copy" && (
        <>
          <rect {...common} x="9" y="9" width="10.5" height="11.5" rx="2" />
          <path
            {...common}
            d="M15 9V6A1.5 1.5 0 0 0 13.5 4.5H6A1.5 1.5 0 0 0 4.5 6V15.5A1.5 1.5 0 0 0 6 17H9"
          />
        </>
      )}
      {name === "swap" && (
        <path {...common} d="M5 8.5H19M15.5 5L19 8.5L15.5 12M19 15.5H5M8.5 12L5 15.5L8.5 19" />
      )}
      {name === "shuffle" && (
        <path
          {...common}
          d="M4 7H8.5L15.5 17H20M17.5 14.5L20 17L17.5 19.5M4 17H8.5L15.5 7H20M17.5 4.5L20 7L17.5 9.5"
        />
      )}
      {name === "eye" && (
        <>
          <path
            {...common}
            d="M2.5 12C4.6 7.8 8 5.8 12 5.8C16 5.8 19.4 7.8 21.5 12C19.4 16.2 16 18.2 12 18.2C8 18.2 4.6 16.2 2.5 12Z"
          />
          <circle {...common} cx="12" cy="12" r="2.8" />
        </>
      )}
      {name === "eye-off" && (
        <>
          <path {...common} d="M3.5 3.5L20.5 20.5" />
          <path
            {...common}
            d="M6.4 6.6C4.7 7.9 3.4 9.7 2.5 12C4.6 16.2 8 18.2 12 18.2C14.1 18.2 16 17.6 17.6 16.5"
          />
          <path
            {...common}
            d="M10.3 6C10.9 5.9 11.4 5.8 12 5.8C16 5.8 19.4 7.8 21.5 12C20.9 13.2 20.1 14.3 19.2 15.1"
          />
        </>
      )}
      {name === "chevron-left" && <path {...common} d="M15 6L9 12L15 18" />}
      {name === "chevron-right" && <path {...common} d="M9 6L15 12L9 18" />}
      {name === "chevron-up" && <path {...common} d="M6 15L12 9L18 15" />}
      {name === "chevron-down" && <path {...common} d="M6 9L12 15L18 9" />}
      {name === "arrow-right" && <path {...common} d="M5 12H19M13.5 6.5L19 12L13.5 17.5" />}
      {name === "sparkles" && (
        <>
          <path
            {...common}
            d="M12 3.5L13.7 8.8L19 10.5L13.7 12.2L12 17.5L10.3 12.2L5 10.5L10.3 8.8L12 3.5Z"
          />
          <path
            {...common}
            d="M18.5 15.5L19.3 17.7L21.5 18.5L19.3 19.3L18.5 21.5L17.7 19.3L15.5 18.5L17.7 17.7L18.5 15.5Z"
          />
        </>
      )}
      {name === "shield" && (
        <path
          {...common}
          d="M12 3.5L19 6.5V11.8C19 16.1 16.1 19.5 12 20.8C7.9 19.5 5 16.1 5 11.8V6.5L12 3.5Z"
        />
      )}
      {name === "lock" && (
        <>
          <rect {...common} x="5.5" y="10.5" width="13" height="9.5" rx="2" />
          <path {...common} d="M8.5 10.5V7.5A3.5 3.5 0 0 1 15.5 7.5V10.5" />
        </>
      )}
      {name === "unlock" && (
        <>
          <rect {...common} x="5.5" y="10.5" width="13" height="9.5" rx="2" />
          <path {...common} d="M8.5 10.5V7.5A3.5 3.5 0 0 1 15 6" />
        </>
      )}
      {name === "settings" && (
        <>
          <path
            {...common}
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
          />
          <circle {...common} cx="12" cy="12" r="3" />
        </>
      )}
      {name === "history" && (
        <>
          <path {...common} d="M4.5 12A7.5 7.5 0 1 1 6.7 17.3" />
          <path {...common} d="M4.5 7.5V12H9" />
          <path {...common} d="M12 8.2V12.2L14.8 14" />
        </>
      )}
      {name === "palette" && (
        <>
          <path
            {...common}
            d="M12 3.8C7.3 3.8 3.8 7.3 3.8 11.8C3.8 16.1 7.1 19.6 11.4 19.6H12.9C14.1 19.6 14.9 18.8 14.9 17.8C14.9 17.1 14.6 16.6 14.3 16.1C14 15.7 14.3 15 15 15H16.5C18.8 15 20.4 13.3 20.4 11.1C20.4 6.9 16.7 3.8 12 3.8Z"
          />
          <circle cx="8.2" cy="10.8" r="1" fill="currentColor" />
          <circle cx="11.2" cy="8.2" r="1" fill="currentColor" />
          <circle cx="15" cy="9" r="1" fill="currentColor" />
        </>
      )}
      {name === "share" && (
        <>
          <circle {...common} cx="17.5" cy="6" r="2.2" />
          <circle {...common} cx="6.5" cy="12" r="2.2" />
          <circle {...common} cx="17.5" cy="18" r="2.2" />
          <path {...common} d="M8.5 10.9L15.4 7.1M8.5 13.1L15.4 16.9" />
        </>
      )}
      {name === "duplicate" && (
        <>
          <rect {...common} x="8" y="8" width="11.5" height="11.5" rx="2" />
          <path
            {...common}
            d="M16 8V5.8A1.3 1.3 0 0 0 14.7 4.5H5.8A1.3 1.3 0 0 0 4.5 5.8V14.7A1.3 1.3 0 0 0 5.8 16H8"
          />
        </>
      )}
      {name === "trash" && (
        <path
          {...common}
          d="M5 7H19M9.5 7V4.8H14.5V7M7.2 7L8 19.2H16L16.8 7M10.2 10.5V16M13.8 10.5V16"
        />
      )}
      {name === "import" && (
        <path
          {...common}
          d="M12 4.5V14.5M8.5 11L12 14.5L15.5 11M5 16.5V18.5A1 1 0 0 0 6 19.5H18A1 1 0 0 0 19 18.5V16.5"
        />
      )}
      {name === "export" && (
        <path
          {...common}
          d="M12 14.5V4.5M8.5 8L12 4.5L15.5 8M5 16.5V18.5A1 1 0 0 0 6 19.5H18A1 1 0 0 0 19 18.5V16.5"
        />
      )}
      {name === "play" && (
        <path {...common} d="M7.5 5.5L18.5 12L7.5 18.5V5.5Z" fill="currentColor" />
      )}
      {name === "log" && (
        <>
          <path
            {...common}
            d="M14.5 3.5H7A2 2 0 0 0 5 5.5V18.5A2 2 0 0 0 7 20.5H17A2 2 0 0 0 19 18.5V8L14.5 3.5Z"
          />
          <path {...common} d="M14 3.5V8.5H19" />
          <path {...common} d="M8.5 12H15.5M8.5 15.5H13.5" />
        </>
      )}
      {name === "bot" && (
        <>
          <rect {...common} x="4.5" y="7.5" width="15" height="11.5" rx="3" />
          <path {...common} d="M12 4V7.5M9.2 13H9.3M14.7 13H14.8M9 16H15" />
        </>
      )}
      {name === "wifi" && (
        <>
          <path {...common} d="M4.5 9.5C8.6 6 15.4 6 19.5 9.5" />
          <path {...common} d="M7.5 13C10 10.8 14 10.8 16.5 13" />
          <circle cx="12" cy="17.2" r="1.4" fill="currentColor" />
        </>
      )}
      {name === "users" && (
        <>
          <circle {...common} cx="8.5" cy="9" r="2.8" />
          <circle {...common} cx="15.5" cy="9" r="2.8" />
          <path {...common} d="M3.5 18.5C3.5 15.8 5.7 14 8.5 14C11.3 14 13.5 15.8 13.5 18.5" />
          <path {...common} d="M13.5 14.4C14.1 14.1 14.8 14 15.5 14C18.3 14 20.5 15.8 20.5 18.5" />
        </>
      )}
      {name === "github" && (
        <path
          fill="currentColor"
          d="M12 3A9 9 0 0 0 9.15 20.54C9.6 20.62 9.77 20.34 9.77 20.1V18.5C7.27 19.04 6.75 17.3 6.75 17.3C6.34 16.26 5.75 15.98 5.75 15.98C4.94 15.42 5.81 15.43 5.81 15.43C6.71 15.5 7.19 16.36 7.19 16.36C7.99 17.73 9.29 17.33 9.81 17.1C9.89 16.52 10.12 16.12 10.38 15.9C8.38 15.67 6.28 14.9 6.28 11.45C6.28 10.47 6.63 9.67 7.21 9.04C7.12 8.81 6.81 7.89 7.3 6.64C7.3 6.64 8.06 6.4 9.78 7.56A8.6 8.6 0 0 1 14.22 7.56C15.94 6.4 16.7 6.64 16.7 6.64C17.19 7.89 16.88 8.81 16.79 9.04C17.37 9.67 17.72 10.47 17.72 11.45C17.72 14.91 15.61 15.67 13.61 15.89C13.93 16.17 14.22 16.72 14.22 17.56V20.1C14.22 20.34 14.39 20.63 14.85 20.54A9 9 0 0 0 12 3Z"
        />
      )}
      {name === "google" && (
        <path
          fill="currentColor"
          d="M12.2 10.4V13.8H17C16.78 15.16 15.54 17.2 12.2 17.2C9.3 17.2 6.95 14.8 6.95 11.9C6.95 9 9.3 6.6 12.2 6.6C13.85 6.6 14.95 7.3 15.58 7.9L18.18 5.4C16.64 3.96 14.62 3.1 12.2 3.1C7.35 3.1 3.4 7.05 3.4 11.9C3.4 16.75 7.35 20.7 12.2 20.7C17.28 20.7 20.65 17.12 20.65 12.1C20.65 11.52 20.59 11.02 20.48 10.4H12.2Z"
        />
      )}
      {name === "guest" && (
        <>
          <circle {...common} cx="12" cy="8.5" r="3.2" />
          <path {...common} d="M5.5 19.2C6 15.8 8.7 14 12 14C15.3 14 18 15.8 18.5 19.2" />
          <path {...common} d="M18.5 5.5H21M19.75 4.25V6.75" />
        </>
      )}
      {name === "sliders" && (
        <>
          <path {...common} d="M4 7H20M4 17H20" />
          <circle {...common} cx="9" cy="7" r="2.2" fill="#ffffff" />
          <circle {...common} cx="15" cy="17" r="2.2" fill="#ffffff" />
        </>
      )}
      {name === "ban" && (
        <>
          <circle {...common} cx="12" cy="12" r="8" />
          <path {...common} d="M6.4 6.4L17.6 17.6" />
        </>
      )}
      {name === "anchor" && (
        <>
          <circle {...common} cx="12" cy="5.5" r="2" />
          <path
            {...common}
            d="M12 7.5V19.5M8.5 11H15.5M5.5 14.5C5.5 17.8 8.4 19.5 12 19.5C15.6 19.5 18.5 17.8 18.5 14.5"
          />
        </>
      )}
      {name === "layers" && (
        <>
          <path {...common} d="M12 4L4 8.5L12 13L20 8.5L12 4Z" />
          <path {...common} d="M4 13L12 17.5L20 13" />
          <path {...common} d="M4 17L12 21L20 17" />
        </>
      )}
      {name === "bolt" && <path {...common} d="M13 3L5.5 13.5H11.5L10.5 21L18.5 10.5H12.5L13 3Z" />}
      {name === "panel-right-close" && (
        <>
          <rect {...common} x="3.5" y="4" width="17" height="16" rx="2" />
          <path {...common} d="M15 4V20" />
          <path {...common} d="M8.5 9.5L11 12L8.5 14.5" />
        </>
      )}
      {name === "panel-right-open" && (
        <>
          <rect {...common} x="3.5" y="4" width="17" height="16" rx="2" />
          <path {...common} d="M15 4V20" />
          <path {...common} d="M11 9.5L8.5 12L11 14.5" />
        </>
      )}
      {name === "flag" && (
        <>
          <path {...common} d="M5.5 20.5V4.5" />
          <path
            {...common}
            d="M5.5 5.2C7.8 4 10.2 4 12.2 5.2C14.2 6.4 16.4 6.4 18.8 5.2V14C16.4 15.2 14.2 15.2 12.2 14C10.2 12.8 7.8 12.8 5.5 14"
          />
        </>
      )}
      {name === "log-out" && (
        <>
          <path {...common} d="M10 4.5H6.5A2 2 0 0 0 4.5 6.5V17.5A2 2 0 0 0 6.5 19.5H10" />
          <path {...common} d="M15.5 8.5L19.5 12L15.5 15.5" />
          <path {...common} d="M10 12H19.5" />
        </>
      )}
      {name === "clock" && (
        <>
          <circle {...common} cx="12" cy="12" r="8" />
          <path {...common} d="M12 7.5V12L15 14" />
        </>
      )}
    </svg>
  );
}
