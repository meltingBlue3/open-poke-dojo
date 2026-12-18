import { AVATAR_OPTIONS, type AvatarAttribute } from "./cosmetics.js";
export function TrainerGlyph({ attribute }: { attribute: AvatarAttribute }) {
  return {
    grass: (
      <svg viewBox="0 0 24 24">
        <path d="M12 2.5C7 7 5.2 11.4 5.2 14.8c0 3.7 2.8 6.4 6.8 6.4s6.8-2.7 6.8-6.4C18.8 11.4 17 7 12 2.5zm0 15.8c-.4-2.5-.4-5.7 0-9.6.4 3.9.4 7.1 0 9.6z" />
      </svg>
    ),
    fire: (
      <svg viewBox="0 0 24 24">
        <path d="M12.7 2.2c.6 3.5-1.5 5.4-1.5 7.4 0 1 .7 1.7 1.6 1.7 1.3 0 2.3-1.4 2.1-3.3 2.5 1.8 4.1 4.6 4.1 7.6 0 3.7-3 6.4-7 6.4s-7-2.7-7-6.5c0-3.4 2.2-6.2 4.3-8.4 1.5-1.6 2.8-3.1 3.4-4.9z" />
      </svg>
    ),
    water: (
      <svg viewBox="0 0 24 24">
        <path d="M12 2.4C9 7.2 5.4 11.3 5.4 15.1c0 3.7 2.9 6.5 6.6 6.5s6.6-2.8 6.6-6.5C18.6 11.3 15 7.2 12 2.4z" />
      </svg>
    ),
    lightning: (
      <svg viewBox="0 0 24 24">
        <path d="M14.6 2L6 13.2h5.3L9.4 22 18 10.8h-5.3L14.6 2z" />
      </svg>
    ),
    psychic: (
      <svg viewBox="0 0 24 24">
        <path d="M12 5.5C6.8 5.5 2.7 9 1.6 12c1.1 3 5.2 6.5 10.4 6.5s9.3-3.5 10.4-6.5C21.3 9 17.2 5.5 12 5.5zm0 10.2a3.7 3.7 0 1 1 0-7.4 3.7 3.7 0 0 1 0 7.4zm0-5.4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z" />
      </svg>
    ),
    dark: (
      <svg viewBox="0 0 24 24">
        <path d="M15.8 3.6a8.6 8.6 0 1 0 4.6 14.5A7.2 7.2 0 0 1 15.8 3.6z" />
      </svg>
    ),
  }[attribute];
}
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

  return (
    <div
      className={activeTurn ? `opd-active-turn-ring ${className}` : className}
      style={{
        width: size,
        height: size,
        borderRadius: "9999px",
        background: `linear-gradient(135deg, ${option.hex}, color-mix(in srgb,${option.hex} 78%, black))`,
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
      <span style={{ width: "64%", fill: attribute === "lightning" ? "#1b2a4a" : "white" }}>
        <TrainerGlyph attribute={attribute} />
      </span>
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
