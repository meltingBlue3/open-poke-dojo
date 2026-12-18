export type SpecialStatusKind = "poison" | "burn" | "sleep" | "paralysis" | "confusion";

const STATUS_META: Record<SpecialStatusKind, { label: string; bg: string; fg: string }> = {
  poison: { label: "中毒", bg: "#8B3FA8", fg: "#FFFFFF" },
  burn: { label: "灼伤", bg: "#E04F33", fg: "#FFFFFF" },
  sleep: { label: "睡眠", bg: "#3B6FD9", fg: "#FFFFFF" },
  paralysis: { label: "麻痹", bg: "#E6B422", fg: "#1B2A4A" },
  confusion: { label: "混乱", bg: "#D6508C", fg: "#FFFFFF" },
};

export interface StatusBadgeSvgProps {
  status: SpecialStatusKind;
  size?: number;
}

export function StatusBadgeSvg({ status, size = 18 }: StatusBadgeSvgProps) {
  const meta = STATUS_META[status];
  return (
    <span
      title={meta.label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: "9999px",
        backgroundColor: meta.bg,
        border: "1.5px solid #ffffff",
        boxShadow: "0 2px 6px rgba(27,42,74,0.28)",
      }}
    >
      <svg width={size * 0.72} height={size * 0.72} viewBox="0 0 16 16" aria-label={meta.label}>
        {status === "poison" && (
          <>
            <circle cx="5.2" cy="9.5" r="2.2" fill={meta.fg} />
            <circle cx="10.4" cy="6.2" r="2.8" fill={meta.fg} />
            <circle cx="10.8" cy="11.6" r="1.4" fill={meta.fg} />
          </>
        )}
        {status === "burn" && (
          <path
            d="M8.3 2C8.3 2 12.2 5.2 12.2 9C12.2 11.7 10.4 13.8 8 13.8C5.6 13.8 3.8 11.8 3.8 9.2C3.8 7 5.5 5.4 6.2 4.8C6.2 6 7 6.8 7.5 6.8C7.3 4.8 8.3 2 8.3 2Z"
            fill={meta.fg}
          />
        )}
        {status === "sleep" && (
          <path
            d="M3.5 5H9L3.5 11H9M10 3.5H13.2L10 7H13.2"
            fill="none"
            stroke={meta.fg}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {status === "paralysis" && (
          <path d="M9.4 2L4.2 8.8H7.8L6.6 14L11.8 7.2H8.2L9.4 2Z" fill={meta.fg} />
        )}
        {status === "confusion" && (
          <path
            d="M8 8C8 6.8 9.2 6.2 10.2 6.8C11.5 7.6 11.4 9.7 9.8 10.7C7.6 12 4.8 10.5 4.4 8C4 4.8 6.8 2.5 10 3"
            fill="none"
            stroke={meta.fg}
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        )}
      </svg>
    </span>
  );
}
