import { AVATAR_OPTIONS, type AvatarAttribute } from "./cosmetics.js";
import { EnergyIcon } from "./EnergyIcon.js";

const ATTRIBUTE_TO_CODE: Record<AvatarAttribute, number> = {
  grass: 1,
  fire: 2,
  water: 3,
  lightning: 4,
  psychic: 5,
  dark: 7,
};

export interface TrainerAvatarProps {
  attribute: AvatarAttribute;
  size?: number;
  activeTurn?: boolean;
  className?: string;
}

export function TrainerAvatar({
  attribute,
  size = 40,
  activeTurn = false,
  className = "",
}: TrainerAvatarProps) {
  const option = AVATAR_OPTIONS.find((item) => item.id === attribute) ?? AVATAR_OPTIONS[1]!;
  const code = ATTRIBUTE_TO_CODE[attribute];
  return (
    <div
      className={activeTurn ? `opd-active-turn-ring ${className}` : className}
      style={{
        width: size,
        height: size,
        borderRadius: "9999px",
        background: `radial-gradient(circle at 30% 25%, ${option.softHex} 0%, ${option.hex} 100%)`,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        flexShrink: 0,
        border: "2px solid rgba(255,255,255,0.9)",
        boxShadow: "0 4px 12px rgba(27,42,74,0.14)",
      }}
      aria-label={option.name}
    >
      <EnergyIcon code={code} size={Math.round(size * 0.58)} />
      {activeTurn && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            right: -1,
            bottom: -1,
            width: Math.max(8, Math.round(size * 0.24)),
            height: Math.max(8, Math.round(size * 0.24)),
            borderRadius: "9999px",
            backgroundColor: "var(--mint)",
            border: "2px solid #ffffff",
          }}
        />
      )}
    </div>
  );
}
