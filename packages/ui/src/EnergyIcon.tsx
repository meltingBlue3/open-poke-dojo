import type { SVGProps } from "react";

export interface AttributeMeta {
  code: number;
  key: string;
  label: string;
  hex: string;
  lightHex: string;
}

export const ATTRIBUTE_META: Record<number, AttributeMeta> = {
  1: { code: 1, key: "grass", label: "草", hex: "#4B9B42", lightHex: "#DFF1DC" },
  2: { code: 2, key: "fire", label: "火", hex: "#E04F33", lightHex: "#FDE5DF" },
  3: { code: 3, key: "water", label: "水", hex: "#2D8AD3", lightHex: "#DCEFFA" },
  4: { code: 4, key: "lightning", label: "雷", hex: "#E6B422", lightHex: "#FCF4D6" },
  5: { code: 5, key: "psychic", label: "超", hex: "#9456B8", lightHex: "#EFE2F7" },
  6: { code: 6, key: "fighting", label: "斗", hex: "#C5692D", lightHex: "#F9E7DB" },
  7: { code: 7, key: "darkness", label: "恶", hex: "#2D5361", lightHex: "#DEE7EB" },
  8: { code: 8, key: "metal", label: "钢", hex: "#7D8B99", lightHex: "#E7ECEF" },
  9: { code: 9, key: "fairy", label: "妖", hex: "#D67BA8", lightHex: "#FBE8F1" },
  10: { code: 10, key: "dragon", label: "龙", hex: "#A4A12E", lightHex: "#F3F2D6" },
  11: { code: 11, key: "colorless", label: "无色", hex: "#949BA4", lightHex: "#ECEFF2" },
};

export function getAttributeMeta(code: number | undefined): AttributeMeta {
  if (code !== undefined && ATTRIBUTE_META[code]) {
    return ATTRIBUTE_META[code]!;
  }
  return ATTRIBUTE_META[11]!;
}

export interface EnergyIconProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  code: number | number[];
  size?: number;
}

function EnergyGlyph({ code }: { code: number }) {
  switch (code) {
    case 1: // Grass leaf
      return (
        <path
          d="M12 4.5C8 6.5 6.3 10.6 7.5 14.5C8.5 17.5 12 19 12 19C12 19 15.5 17.5 16.5 14.5C17.7 10.6 16 6.5 12 4.5ZM12 7.5V17.2M12 11.2L14.5 9.6M12 13.8L9.5 12.2"
          fill="#ffffff"
          stroke="#4B9B42"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      );
    case 2: // Fire flame
      return (
        <path
          d="M12.3 4.3C12.3 4.3 16.8 7.8 16.8 12.6C16.8 16 14.7 18.6 12 18.6C9.3 18.6 7.2 16.2 7.2 13.1C7.2 10.4 9.1 8.5 9.8 7.8C9.8 9.2 10.6 10.1 11.2 10.1C11 7.6 12.3 4.3 12.3 4.3ZM12 12.1C11 13.2 10.5 14.2 10.5 15.1C10.5 16.2 11.2 16.9 12 16.9C12.9 16.9 13.6 16.2 13.6 15.1C13.6 14.1 12.8 13.1 12 12.1Z"
          fill="#ffffff"
        />
      );
    case 3: // Water drop
      return (
        <path
          d="M12 4.2C12 4.2 17 10.1 17 13.7C17 16.6 14.8 18.8 12 18.8C9.2 18.8 7 16.6 7 13.7C7 10.1 12 4.2 12 4.2ZM10.1 13.4C9.7 14.7 10.2 16.1 11.4 16.7"
          fill="#ffffff"
          stroke="#2D8AD3"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      );
    case 4: // Lightning bolt
      return <path d="M13.6 4.2L7.5 12.5H11.5L10.3 19.6L16.7 10.8H12.6L13.6 4.2Z" fill="#1b2a4a" />;
    case 5: // Psychic eye
      return (
        <>
          <path
            d="M5 12C6.8 8.7 9.2 7.3 12 7.3C14.8 7.3 17.2 8.7 19 12C17.2 15.3 14.8 16.7 12 16.7C9.2 16.7 6.8 15.3 5 12Z"
            fill="#ffffff"
          />
          <circle cx="12" cy="12" r="2.7" fill="#9456B8" />
          <circle cx="12" cy="12" r="1.2" fill="#ffffff" />
        </>
      );
    case 6: // Fighting fist
      return (
        <path
          d="M8 9.2C8 8.3 8.7 7.6 9.6 7.6H14.8C15.9 7.6 16.8 8.5 16.8 9.6V13.6C16.8 15.9 14.9 17.6 12.5 17.6H10.7C8.8 17.6 7.2 16 7.2 14.1V11.3C7.2 10.4 7.6 9.8 8 9.2Z"
          fill="#ffffff"
        />
      );
    case 7: // Darkness crescent
      return (
        <path
          d="M14.7 5.5C11.4 5.8 8.8 8.6 8.8 12C8.8 15.4 11.4 18.2 14.7 18.5C13.9 18.8 13 19 12.1 19C8.2 19 5.1 15.9 5.1 12C5.1 8.1 8.2 5 12.1 5C13 5 13.9 5.2 14.7 5.5Z"
          fill="#ffffff"
        />
      );
    case 8: // Metal tri-plate
      return <path d="M12 4.8L17.6 15.8H6.4L12 4.8ZM12 9.4L9.5 14.2H14.5L12 9.4Z" fill="#ffffff" />;
    case 9: // Fairy four-point sparkle
      return (
        <path
          d="M12 4.6L14.2 9.8L19.4 12L14.2 14.2L12 19.4L9.8 14.2L4.6 12L9.8 9.8L12 4.6Z"
          fill="#ffffff"
        />
      );
    case 10: // Dragon crest
      return (
        <path
          d="M6.4 8.5L12 5L17.6 8.5L15.4 12.3L17.6 16.2L12 19L6.4 16.2L8.6 12.3L6.4 8.5ZM12 8.2L9.8 12.3L12 15.8L14.2 12.3L12 8.2Z"
          fill="#ffffff"
        />
      );
    default: // 11 Colorless 6-point star
      return (
        <path
          d="M12 4.5L13.7 9.1L18.5 8.2L15.3 12L18.5 15.8L13.7 14.9L12 19.5L10.3 14.9L5.5 15.8L8.7 12L5.5 8.2L10.3 9.1L12 4.5Z"
          fill="#1b2a4a"
        />
      );
  }
}

export function EnergyIcon({ code, size = 18, className, ...rest }: EnergyIconProps) {
  const choices = Array.isArray(code) ? code.map(getAttributeMeta) : [];
  const meta = getAttributeMeta(typeof code === "number" ? code : code[0]);
  const multiple = choices.length > 1;
  const label = multiple ? choices.map((c) => c.label).join("、") : meta.label;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label={`${label}能量`}
      className={className}
      {...rest}
    >
      <circle
        cx="12"
        cy="12"
        r="11"
        fill={meta.hex}
        stroke="rgba(255,255,255,0.85)"
        strokeWidth="1.4"
      />
      {multiple &&
        choices.map(({ hex }, i) => (
          <circle
            key={i}
            cx="12"
            cy="12"
            r="5"
            fill="none"
            stroke={hex}
            strokeWidth="10"
            pathLength={choices.length}
            strokeDasharray={`1 ${choices.length - 1}`}
            strokeDashoffset={-i}
          />
        ))}
      <circle cx="12" cy="12" r="9.4" fill="none" stroke="rgba(27,42,74,0.16)" strokeWidth="0.8" />
      {multiple ? <circle cx="12" cy="12" r="3" fill="white" /> : <EnergyGlyph code={meta.code} />}
    </svg>
  );
}
