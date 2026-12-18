import type { CoinId } from "./cosmetics.js";

export interface CoinSvgProps {
  coinId: CoinId | string;
  size?: number;
  side?: "heads" | "tails";
  spinning?: boolean;
  className?: string;
}

const COIN_STYLES: Record<
  CoinId,
  { rimA: string; rimB: string; faceA: string; faceB: string; emblem: string; accent: string }
> = {
  "poke-gold": {
    rimA: "#fff3b0",
    rimB: "#c88d12",
    faceA: "#ffda6b",
    faceB: "#d49718",
    emblem: "#e04f33",
    accent: "#1b2a4a",
  },
  "great-blue": {
    rimA: "#bae6fd",
    rimB: "#1d5fa7",
    faceA: "#4ea8de",
    faceB: "#1b4980",
    emblem: "#e04f33",
    accent: "#ffffff",
  },
  "ultra-black-gold": {
    rimA: "#ffe07d",
    rimB: "#a87611",
    faceA: "#2b3752",
    faceB: "#111827",
    emblem: "#ffc93c",
    accent: "#f8fafc",
  },
  "dojo-silver": {
    rimA: "#f8fafc",
    rimB: "#64748b",
    faceA: "#e2e8f0",
    faceB: "#94a3b8",
    emblem: "#1b2a4a",
    accent: "#2ecc9a",
  },
};

export function CoinSvg({
  coinId,
  size = 64,
  side = "heads",
  spinning = false,
  className = "",
}: CoinSvgProps) {
  const key = (coinId in COIN_STYLES ? coinId : "poke-gold") as CoinId;
  const s = COIN_STYLES[key];
  const uid = `opd-coin-${key}-${side}`;

  return (
    <div
      className={spinning ? `opd-coin-spinning ${className}` : className}
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        perspective: "600px",
      }}
      role="img"
      aria-label={side === "heads" ? "硬币正面" : "硬币反面"}
    >
      <svg width={size} height={size} viewBox="0 0 80 80">
        <defs>
          <linearGradient id={`${uid}-rim`} x1="15%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stopColor={s.rimA} />
            <stop offset="100%" stopColor={s.rimB} />
          </linearGradient>
          <radialGradient id={`${uid}-face`} cx="35%" cy="30%" r="72%">
            <stop offset="0%" stopColor={s.faceA} />
            <stop offset="100%" stopColor={s.faceB} />
          </radialGradient>
        </defs>
        <circle cx="40" cy="40" r="38" fill={`url(#${uid}-rim)`} />
        <circle cx="40" cy="40" r="32.5" fill={`url(#${uid}-face)`} />
        <circle
          cx="40"
          cy="40"
          r="29"
          fill="none"
          stroke={s.rimA}
          strokeWidth="1.2"
          strokeDasharray="3 3"
          strokeOpacity="0.8"
        />
        {side === "heads" ? (
          <>
            <path d="M19 40A21 21 0 0 1 61 40Z" fill={s.emblem} />
            <path d="M19 40A21 21 0 0 0 61 40Z" fill="#ffffff" fillOpacity="0.92" />
            <line x1="18" y1="40" x2="62" y2="40" stroke={s.accent} strokeWidth="3.5" />
            <circle cx="40" cy="40" r="7" fill="#ffffff" stroke={s.accent} strokeWidth="3" />
            <circle cx="40" cy="40" r="2.6" fill={s.emblem} />
          </>
        ) : (
          <>
            <polygon
              points="40,17 59,40 40,63 21,40"
              fill="none"
              stroke={s.rimA}
              strokeWidth="2.8"
            />
            <polygon points="40,26 51,40 40,54 29,40" fill={s.accent} fillOpacity="0.85" />
            <circle cx="40" cy="40" r="5" fill={s.rimA} />
          </>
        )}
        <path
          d="M22 21C29 15 41 13 52 17"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeOpacity="0.45"
        />
      </svg>
    </div>
  );
}
