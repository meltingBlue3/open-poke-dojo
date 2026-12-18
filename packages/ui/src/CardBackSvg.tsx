import type { CSSProperties } from "react";
import type { CardBackId } from "./cosmetics.js";

export interface CardBackSvgProps {
  backId: CardBackId | string;
  width?: number | string;
  className?: string;
  style?: CSSProperties;
  highlighted?: boolean;
  label?: string;
}

const PALETTES: Record<
  CardBackId,
  { outer: string; innerA: string; innerB: string; ring: string; accent: string; core: string }
> = {
  "classic-blue": {
    outer: "#163567",
    innerA: "#1d4e9e",
    innerB: "#0f2752",
    ring: "#ffc93c",
    accent: "#6ebcf9",
    core: "#e04f33",
  },
  "crimson-dojo": {
    outer: "#5c141d",
    innerA: "#a3222b",
    innerB: "#3e0d14",
    ring: "#ffc93c",
    accent: "#ff9b71",
    core: "#ffffff",
  },
  "obsidian-tera": {
    outer: "#15192d",
    innerA: "#2f2c64",
    innerB: "#101324",
    ring: "#67e8f9",
    accent: "#c084fc",
    core: "#f8fafc",
  },
  "emerald-forest": {
    outer: "#143d2c",
    innerA: "#25704c",
    innerB: "#0f2e20",
    ring: "#a7f3d0",
    accent: "#ffc93c",
    core: "#ffffff",
  },
};

export function CardBackSvg({
  backId,
  width = "100%",
  className = "",
  style,
  highlighted = false,
  label = "卡背",
}: CardBackSvgProps) {
  const key = (backId in PALETTES ? backId : "classic-blue") as CardBackId;
  const p = PALETTES[key];
  const uid = `opd-cb-${key}`;

  return (
    <div
      className={highlighted ? `opd-playable-glow ${className}` : className}
      style={{
        width,
        aspectRatio: "1 / 1.3967",
        borderRadius: "8%",
        overflow: "hidden",
        position: "relative",
        boxShadow: highlighted
          ? undefined
          : "0 4px 12px rgba(17, 29, 54, 0.24), inset 0 0 0 1px rgba(255,255,255,0.22)",
        ...style,
      }}
      role="img"
      aria-label={label}
    >
      <svg viewBox="0 0 140 196" width="100%" height="100%" preserveAspectRatio="none">
        <defs>
          <radialGradient id={`${uid}-bg`} cx="50%" cy="46%" r="65%">
            <stop offset="0%" stopColor={p.innerA} />
            <stop offset="100%" stopColor={p.innerB} />
          </radialGradient>
        </defs>
        <rect x="0" y="0" width="140" height="196" rx="11" fill={p.outer} />
        <rect
          x="7"
          y="7"
          width="126"
          height="182"
          rx="8"
          fill={`url(#${uid}-bg)`}
          stroke={p.ring}
          strokeWidth="2.2"
        />
        <rect
          x="13"
          y="13"
          width="114"
          height="170"
          rx="5"
          fill="none"
          stroke={p.accent}
          strokeWidth="1"
          strokeOpacity="0.45"
        />
        {/* Decorative geometric corner chevrons */}
        <path
          d="M20 30L30 20M120 30L110 20M20 166L30 176M120 166L110 176"
          stroke={p.ring}
          strokeWidth="2"
          strokeLinecap="round"
          strokeOpacity="0.7"
        />
        {/* Dynamic energy swirl */}
        <ellipse
          cx="70"
          cy="98"
          rx="42"
          ry="58"
          fill="none"
          stroke={p.accent}
          strokeWidth="1.6"
          strokeDasharray="6 4"
          strokeOpacity="0.55"
        />
        <circle
          cx="70"
          cy="98"
          r="32"
          fill="rgba(255,255,255,0.08)"
          stroke={p.ring}
          strokeWidth="2.5"
        />
        {/* Center Poké emblem */}
        <path d="M44 98A26 26 0 0 1 96 98Z" fill={p.core} fillOpacity="0.92" />
        <path d="M44 98A26 26 0 0 0 96 98Z" fill="#ffffff" fillOpacity="0.9" />
        <line x1="42" y1="98" x2="98" y2="98" stroke={p.outer} strokeWidth="4.5" />
        <circle cx="70" cy="98" r="9.5" fill="#ffffff" stroke={p.outer} strokeWidth="3.8" />
        <circle cx="70" cy="98" r="3.6" fill={p.ring} />
        {/* Subtle Dojo diamond marks */}
        <polygon points="70,22 76,30 70,38 64,30" fill={p.ring} fillOpacity="0.85" />
        <polygon points="70,158 76,166 70,174 64,166" fill={p.ring} fillOpacity="0.85" />
      </svg>
    </div>
  );
}
