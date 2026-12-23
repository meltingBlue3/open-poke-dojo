import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { CardCatalogEntry } from "@open-poke-dojo/cards";
import { resolveCardArtUrl } from "./cardArt.js";
import { EnergyIcon, getAttributeMeta } from "./EnergyIcon.js";
import { StatusBadgeSvg, type SpecialStatusKind } from "./StatusBadgeSvg.js";

export interface CardEnergyGroup {
  codes: (number | number[])[];
  label?: string | undefined;
}

export interface CardInPlayHud {
  remainingHp: number;
  maxHp: number;
  hpBonus?: number;
  energyCodes: (number | number[])[];
  energyGroups?: readonly CardEnergyGroup[] | undefined;
  toolCount?: number;
  readonly toolPrints?: number[];
  toolsSuppressed?: boolean;
  statuses?: SpecialStatusKind[];
  evolutionDepth?: number;
  compactHpOnly?: boolean;
}

interface VisibleEnergySlot {
  grouped: boolean;
  codes: (number | number[])[];
  label?: string | undefined;
}

function buildVisibleEnergySlots(
  energyCodes: (number | number[])[],
  energyGroups: readonly CardEnergyGroup[] | undefined,
  maxVisible: number,
): { slots: VisibleEnergySlot[]; overflow: number } {
  if (!energyGroups || energyGroups.length === 0) {
    const shown = energyCodes.slice(0, maxVisible);
    return {
      slots: shown.map((code) => ({ grouped: false, codes: [code] })),
      overflow: Math.max(0, energyCodes.length - shown.length),
    };
  }
  const slots: VisibleEnergySlot[] = [];
  let shown = 0;
  for (const group of energyGroups) {
    if (group.codes.length === 0) continue;
    const remaining = maxVisible - shown;
    if (remaining <= 0) break;
    if (group.codes.length <= remaining) {
      slots.push({
        grouped: group.codes.length > 1,
        codes: group.codes,
        label: group.label,
      });
      shown += group.codes.length;
    } else if (shown === 0) {
      slots.push({
        grouped: group.codes.length > 1,
        codes: group.codes.slice(0, remaining),
        label: group.label,
      });
      shown += remaining;
      break;
    } else {
      break;
    }
  }
  return { slots, overflow: Math.max(0, energyCodes.length - shown) };
}

function renderEnergySlots(slots: VisibleEnergySlot[], iconSize: number, keyPrefix: string) {
  return slots.map((slot, sIdx) =>
    slot.grouped ? (
      <span
        key={`${keyPrefix}-g-${sIdx}`}
        className="opd-energy-group"
        data-testid="energy-card-group"
        title={slot.label}
      >
        {slot.codes.map((code, cIdx) => (
          <EnergyIcon key={`${keyPrefix}-g-${sIdx}-${cIdx}`} code={code} size={iconSize} />
        ))}
      </span>
    ) : (
      <EnergyIcon key={`${keyPrefix}-${sIdx}`} code={slot.codes[0]!} size={iconSize} />
    ),
  );
}

// Card views do not need a gameplay identity or execution material.
export type CardPresentation = Omit<CardCatalogEntry, "gameplayId">;
export interface CardFaceProps {
  card: CardPresentation;
  width?: number | string;
  density?: "micro" | "compact" | "medium" | "full";
  playable?: boolean;
  selected?: boolean;
  validTarget?: boolean;
  abilityReady?: boolean;
  dimmed?: boolean;
  hud?: CardInPlayHud | undefined;
  artBaseUrl?: string | undefined;
  onClick?: (() => void) | undefined;
  className?: string;
  style?: CSSProperties;
}

const STAGE_LABEL: Record<string, string> = {
  basic: "基础",
  stage1: "1阶",
  stage2: "2阶",
  vstar: "VSTAR",
  vmax: "VMAX",
  restored: "复原",
  vunion: "V-UNION",
};

const TRAINER_META: Record<string, { label: string; bg: string; bar: string }> = {
  item: { label: "物品", bg: "#E7F2FD", bar: "#2D8AD3" },
  supporter: { label: "支援者", bg: "#FDECE6", bar: "#E05A33" },
  pokemon_tool: { label: "道具", bg: "#EFE8FB", bar: "#7C4DCA" },
  stadium: { label: "竞技场", bg: "#E5F6EE", bar: "#259A6D" },
};

function CardArtworkSvg({ card }: { card: CardPresentation }) {
  const attr = getAttributeMeta(card.attribute);
  const seed = card.printId;
  const uid = `art-${seed}`;

  if (card.category === "energy") {
    return (
      <svg viewBox="0 0 180 250" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id={`${uid}-eg`} cx="50%" cy="48%" r="62%">
            <stop offset="0%" stopColor={attr.lightHex} />
            <stop offset="62%" stopColor={attr.hex} />
            <stop offset="100%" stopColor="#1b2a4a" />
          </radialGradient>
        </defs>
        <rect width="180" height="250" fill={`url(#${uid}-eg)`} />
        <g stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.6">
          <line x1="90" y1="0" x2="90" y2="250" />
          <line x1="0" y1="125" x2="180" y2="125" />
          <line x1="0" y1="30" x2="180" y2="220" />
          <line x1="180" y1="30" x2="0" y2="220" />
        </g>
        <circle
          cx="90"
          cy="122"
          r="56"
          fill="rgba(255,255,255,0.16)"
          stroke="#ffffff"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
        <circle cx="90" cy="122" r="40" fill="rgba(255,255,255,0.22)" />
      </svg>
    );
  }

  if (card.category === "trainer") {
    const tMeta = TRAINER_META[card.subtype ?? "item"] ?? TRAINER_META.item!;
    return (
      <svg viewBox="0 0 180 104" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={`${uid}-tr`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={tMeta.bar} stopOpacity="0.26" />
            <stop offset="55%" stopColor="#ffffff" stopOpacity="0.92" />
            <stop offset="100%" stopColor={tMeta.bar} stopOpacity="0.38" />
          </linearGradient>
        </defs>
        <rect width="180" height="104" fill={`url(#${uid}-tr)`} />
        <circle cx="145" cy="20" r="34" fill={tMeta.bar} fillOpacity="0.14" />
        <circle cx="34" cy="86" r="28" fill={tMeta.bar} fillOpacity="0.12" />
        {/* Stylized trainer object emblem */}
        {card.subtype === "stadium" ? (
          <g fill="none" stroke={tMeta.bar} strokeWidth="3">
            <ellipse cx="90" cy="64" rx="50" ry="20" fill={tMeta.bar} fillOpacity="0.14" />
            <path d="M52 64V40L90 22L128 40V64" strokeLinecap="round" strokeLinejoin="round" />
            <line x1="90" y1="22" x2="90" y2="84" strokeOpacity="0.45" />
          </g>
        ) : card.subtype === "supporter" ? (
          <g>
            <circle cx="90" cy="40" r="16" fill={tMeta.bar} fillOpacity="0.86" />
            <path
              d="M58 84C62 64 74 58 90 58C106 58 118 64 122 84Z"
              fill={tMeta.bar}
              fillOpacity="0.72"
            />
            <path
              d="M72 34L90 24L108 34"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
        ) : card.subtype === "pokemon_tool" ? (
          <g>
            <polygon
              points="90,16 124,42 110,84 70,84 56,42"
              fill={tMeta.bar}
              fillOpacity="0.2"
              stroke={tMeta.bar}
              strokeWidth="3"
            />
            <circle cx="90" cy="52" r="14" fill={tMeta.bar} fillOpacity="0.88" />
            <circle cx="90" cy="52" r="5" fill="#ffffff" />
          </g>
        ) : (
          <g>
            <circle cx="90" cy="52" r="26" fill={tMeta.bar} fillOpacity="0.85" />
            <path d="M64 52A26 26 0 0 0 116 52Z" fill="#ffffff" />
            <line x1="63" y1="52" x2="117" y2="52" stroke="#1b2a4a" strokeWidth="4" />
            <circle cx="90" cy="52" r="7.5" fill="#ffffff" stroke="#1b2a4a" strokeWidth="3.2" />
          </g>
        )}
      </svg>
    );
  }

  // Pokémon bespoke layered vector scene keyed by printId & attribute
  const isRuleBox = card.ruleTags.length > 0;
  const variant = seed % 5;
  return (
    <svg viewBox="0 0 180 108" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${uid}-pk`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={isRuleBox ? "#1b2a4a" : attr.lightHex} />
          <stop offset="52%" stopColor={attr.hex} stopOpacity={isRuleBox ? "0.9" : "0.62"} />
          <stop offset="100%" stopColor={isRuleBox ? "#121b33" : attr.lightHex} />
        </linearGradient>
        <radialGradient id={`${uid}-glow`} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={isRuleBox ? "0.42" : "0.75"} />
          <stop offset="100%" stopColor={attr.hex} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="180" height="108" fill={`url(#${uid}-pk)`} />
      <circle cx="90" cy="52" r="56" fill={`url(#${uid}-glow)`} />
      {/* Dynamic speed lines for ex / rule box */}
      {isRuleBox && (
        <g stroke="#ffc93c" strokeOpacity="0.45" strokeWidth="1.5">
          <line x1="12" y1="16" x2="54" y2="42" />
          <line x1="168" y1="16" x2="126" y2="42" />
          <line x1="18" y1="92" x2="58" y2="68" />
          <line x1="162" y1="92" x2="122" y2="68" />
        </g>
      )}
      {/* Elemental creature silhouette per card variant */}
      {card.attribute === 2 ? (
        // Fire dragon/flame silhouette
        <g>
          <path
            d="M42 84C50 56 64 34 90 22C116 34 130 56 138 84C118 76 105 88 90 92C75 88 62 76 42 84Z"
            fill={isRuleBox ? "#ff7a45" : "#e04f33"}
            fillOpacity="0.92"
          />
          <path
            d="M66 78C72 56 80 42 90 32C100 42 108 56 114 78C104 72 97 80 90 83C83 80 76 72 66 78Z"
            fill="#ffd166"
          />
          <circle cx="81" cy="53" r="3" fill="#1b2a4a" />
          <circle cx="99" cy="53" r="3" fill="#1b2a4a" />
        </g>
      ) : card.attribute === 5 ? (
        // Psychic graceful crest silhouette
        <g>
          <path
            d="M90 18C112 26 124 54 118 88C104 82 96 92 90 94C84 92 76 82 62 88C56 54 68 26 90 18Z"
            fill="#ffffff"
            fillOpacity="0.92"
          />
          <path d="M90 26L110 56L90 82L70 56Z" fill="#9456b8" fillOpacity="0.82" />
          <circle cx="90" cy="54" r="9" fill="#f9a8d4" />
        </g>
      ) : card.attribute === 4 ? (
        // Lightning armored silhouette
        <g>
          <polygon points="90,16 128,46 114,90 66,90 52,46" fill="#1b2a4a" fillOpacity="0.86" />
          <path d="M96 22L72 56H90L84 86L109 50H91L96 22Z" fill="#ffc93c" />
        </g>
      ) : variant === 0 || variant === 2 ? (
        // Geometric cyber/Porygon silhouette
        <g>
          <polygon points="90,18 128,46 112,86 68,86 52,46" fill="#2d8ad3" fillOpacity="0.86" />
          <polygon points="90,26 118,52 90,78 62,52" fill="#ff5a5f" fillOpacity="0.9" />
          <circle cx="90" cy="50" r="8" fill="#ffffff" />
          <circle cx="90" cy="50" r="3.5" fill="#1b2a4a" />
        </g>
      ) : (
        // Classic elemental crest silhouette
        <g>
          <circle cx="90" cy="54" r="30" fill="#ffffff" fillOpacity="0.88" />
          <path
            d="M66 64C70 42 82 32 90 28C98 32 110 42 114 64C104 74 76 74 66 64Z"
            fill={attr.hex}
            fillOpacity="0.88"
          />
          <circle cx="81" cy="52" r="3" fill="#ffffff" />
          <circle cx="99" cy="52" r="3" fill="#ffffff" />
        </g>
      )}
    </svg>
  );
}

export function CardFace({
  card,
  width = "100%",
  density = "medium",
  playable = false,
  selected = false,
  validTarget = false,
  abilityReady = false,
  dimmed = false,
  hud,
  artBaseUrl,
  onClick,
  className = "",
  style,
}: CardFaceProps) {
  const artUrl =
    card.artPrintId === null
      ? null
      : resolveCardArtUrl(
          card.artPrintId ?? card.printId,
          artBaseUrl,
          density !== "full" &&
            (typeof width === "number"
              ? width <= 160
              : density === "micro" || density === "compact"),
        );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [artUrl]);

  const attr = getAttributeMeta(card.attribute);
  const isRuleBox = card.ruleTags.length > 0;
  const trainerMeta =
    card.category === "trainer"
      ? (TRAINER_META[card.subtype ?? "item"] ?? TRAINER_META.item!)
      : null;

  const isMicro = density === "micro";
  const isCompact = density === "compact" || isMicro;
  const isFull = density === "full";

  const frameBg =
    card.category === "energy"
      ? attr.hex
      : card.category === "trainer"
        ? trainerMeta!.bg
        : isRuleBox
          ? "#1c2842"
          : attr.lightHex;

  const borderColor = selected
    ? "var(--blue)"
    : validTarget
      ? "var(--mint)"
      : playable
        ? "var(--yellow)"
        : isRuleBox
          ? "#ffc93c"
          : "#dce4f0";

  const damage = hud ? Math.max(0, hud.maxHp - hud.remainingHp) : 0;
  const hpRatio = hud && hud.maxHp > 0 ? Math.max(0, Math.min(1, hud.remainingHp / hud.maxHp)) : 1;
  const hpBarColor =
    hpRatio > 0.5 ? "var(--mint)" : hpRatio > 0.25 ? "var(--yellow)" : "var(--coral)";

  const stateClass = validTarget
    ? "opd-target-pulse"
    : playable
      ? "opd-playable-glow"
      : abilityReady
        ? "opd-ability-ready"
        : "";
  const interactiveClass = onClick ? "opd-card-interactive" : "";
  const evoDepth = hud?.evolutionDepth ?? 1;
  const evoClass = evoDepth >= 3 ? "has-evo has-evo2" : evoDepth >= 2 ? "has-evo" : "";
  const condClasses = [
    hud?.statuses?.includes("sleep") ? "cond-sleep" : "",
    hud?.statuses?.includes("paralysis") ? "cond-paralysis" : "",
    hud?.statuses?.includes("confusion") ? "cond-confusion" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  };

  const showRealArtImg = Boolean(artUrl && !imgFailed);

  return (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={
        onClick
          ? hud
            ? `${card.name}，剩余 HP ${hud.remainingHp}/${hud.maxHp}`
            : card.name
          : undefined
      }
      onClick={onClick}
      onKeyDown={onClick ? handleKeyDown : undefined}
      className={`opd-card-face ${stateClass} ${interactiveClass} ${evoClass} ${condClasses} ${className}`.trim()}
      style={{
        width,
        aspectRatio: "1 / 1.3967",
        borderRadius: isMicro ? 6 : 10,
        position: "relative",
        isolation: evoDepth >= 2 ? "isolate" : undefined,
        backgroundColor: evoDepth >= 2 ? "transparent" : frameBg,
        border:
          showRealArtImg && !selected && !validTarget
            ? "none"
            : `${selected || validTarget ? 2.5 : 2}px solid ${borderColor}`,
        boxShadow: selected
          ? "0 0 0 3px rgba(47,128,237,0.34), 0 8px 20px rgba(27,42,74,0.22)"
          : "0 4px 12px rgba(27,42,74,0.16)",
        overflow: hud ? "visible" : "hidden",
        userSelect: "none",
        opacity: dimmed ? 0.52 : 1,
        cursor: onClick ? "pointer" : "default",
        color: isRuleBox && card.category === "pokemon" ? "#f8fafc" : "#1b2a4a",
        display: "flex",
        flexDirection: "column",
        fontFamily: "var(--font-sans)",
        ...style,
      }}
      data-card-print-id={card.printId}
      data-card-name={card.name}
    >
      <div
        className="opd-card-surface"
        style={{
          position: "relative",
          zIndex: 1,
          width: "100%",
          height: "100%",
          borderRadius: "inherit",
          overflow: "hidden",
          backgroundColor: frameBg,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {showRealArtImg ? (
          <img
            src={artUrl!}
            alt={card.name}
            draggable={false}
            onError={() => setImgFailed(true)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              borderRadius: "inherit",
              display: "block",
            }}
          />
        ) : card.category === "energy" ? (
          <div style={{ position: "relative", width: "100%", height: "100%" }}>
            <CardArtworkSvg card={card} />
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "space-between",
                padding: isMicro ? "4px 3px" : "8px 6px",
              }}
            >
              <span
                style={{
                  fontSize: isMicro ? 8 : isCompact ? 9 : isFull ? 14 : 10.5,
                  fontWeight: 700,
                  color: "#ffffff",
                  textShadow: "0 1px 4px rgba(17,29,54,0.65)",
                  textAlign: "center",
                  lineHeight: 1.15,
                }}
              >
                {card.name}
              </span>
              <EnergyIcon
                code={card.attribute ?? 11}
                size={isMicro ? 22 : isCompact ? 30 : isFull ? 66 : 38}
              />
              {isFull && card.energyText && (
                <p
                  style={{
                    margin: "4px 0",
                    padding: "8px 10px",
                    borderRadius: 6,
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: "#ffffff",
                    backgroundColor: "rgba(27,42,74,0.86)",
                    textAlign: "left",
                    overflowWrap: "anywhere",
                  }}
                >
                  {card.energyText}
                </p>
              )}
              <span
                style={{
                  fontSize: isMicro ? 7 : isFull ? 11 : 8,
                  fontWeight: 600,
                  color: "rgba(255,255,255,0.88)",
                  backgroundColor: "rgba(27,42,74,0.45)",
                  padding: "1px 6px",
                  borderRadius: 999,
                }}
              >
                {card.basic === false ? "特殊能量" : "能量"}
              </span>
            </div>
          </div>
        ) : (
          <>
            {/* Card Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 3,
                padding: isMicro ? "2px 3px" : isFull ? "7px 10px 4px" : "4px 6px 2px",
                background:
                  card.category === "trainer"
                    ? trainerMeta!.bar
                    : isRuleBox
                      ? "linear-gradient(90deg, rgba(255,201,60,0.22), rgba(47,128,237,0.18))"
                      : "rgba(255,255,255,0.68)",
                color: card.category === "trainer" ? "#ffffff" : undefined,
                flexShrink: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 3, minWidth: 0 }}>
                {!isMicro && card.category === "pokemon" && card.stage && (
                  <span
                    style={{
                      fontSize: isFull ? 10 : 7.5,
                      fontWeight: 700,
                      padding: "1px 4px",
                      borderRadius: 4,
                      backgroundColor: isRuleBox ? "rgba(255,201,60,0.25)" : "rgba(27,42,74,0.1)",
                      color: isRuleBox ? "#ffc93c" : "#1b2a4a",
                      flexShrink: 0,
                    }}
                  >
                    {STAGE_LABEL[card.stage] ?? card.stage}
                  </span>
                )}
                {!isMicro && card.category === "trainer" && trainerMeta && (
                  <span
                    style={{
                      fontSize: isFull ? 10 : 7.5,
                      fontWeight: 700,
                      padding: "1px 4px",
                      borderRadius: 4,
                      backgroundColor: "rgba(255,255,255,0.24)",
                      flexShrink: 0,
                    }}
                  >
                    {trainerMeta.label}
                  </span>
                )}
                <span
                  style={{
                    fontSize: isMicro ? 8.5 : isCompact ? 9.5 : isFull ? 15 : 10.5,
                    fontWeight: 800,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    lineHeight: 1.2,
                  }}
                >
                  {card.name}
                </span>
              </div>

              {card.category === "pokemon" && card.hp !== undefined && (
                <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                  <span
                    style={{
                      fontSize: isMicro ? 8 : isCompact ? 9 : isFull ? 14 : 10,
                      fontWeight: 800,
                      color: isRuleBox ? "#ffc93c" : "#1b2a4a",
                    }}
                  >
                    {card.hp}
                  </span>
                  <EnergyIcon
                    code={card.attribute ?? 11}
                    size={isMicro ? 10 : isCompact ? 11 : isFull ? 18 : 13}
                  />
                </div>
              )}
            </div>

            {/* Art Frame */}
            <div
              style={{
                margin: isMicro ? "2px 3px" : isFull ? "3px 10px 6px" : "2px 5px 4px",
                borderRadius: isMicro ? 4 : 6,
                overflow: "hidden",
                border: `1.5px solid ${isRuleBox ? "rgba(255,201,60,0.65)" : "rgba(255,255,255,0.85)"}`,
                flex: isCompact ? "1 1 auto" : "0 0 44%",
                position: "relative",
                minHeight: 0,
              }}
            >
              <CardArtworkSvg card={card} />
              {card.ruleTags.length > 0 && !isMicro && (
                <span
                  style={{
                    position: "absolute",
                    right: 4,
                    bottom: 4,
                    fontSize: isFull ? 10 : 7.5,
                    fontWeight: 800,
                    padding: "1px 5px",
                    borderRadius: 4,
                    backgroundColor: "rgba(27,42,74,0.86)",
                    color: "#ffc93c",
                    letterSpacing: "0.02em",
                  }}
                >
                  {card.ruleTags.join(" / ").toUpperCase()}
                </span>
              )}
            </div>

            {/* Attacks / Abilities / Trainer Text (medium & full density) */}
            {!isCompact && (
              <div
                style={{
                  flex: "1 1 auto",
                  padding: isFull ? "4px 10px 8px" : "2px 6px 5px",
                  display: "flex",
                  flexDirection: "column",
                  gap: isFull ? 6 : 3,
                  minHeight: 0,
                  overflow: "hidden",
                }}
              >
                {card.category === "trainer" ? (
                  <p
                    style={{
                      margin: 0,
                      fontSize: isFull ? 12.5 : 8.5,
                      lineHeight: 1.38,
                      color: "#2b3b5a",
                      display: "-webkit-box",
                      WebkitLineClamp: isFull ? 6 : 3,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {card.trainerText ?? card.name}
                  </p>
                ) : (
                  <>
                    {card.abilitiesSummary.slice(0, 1).map((ab) => (
                      <div
                        key={ab.id}
                        style={{
                          backgroundColor: isRuleBox
                            ? "rgba(255,255,255,0.08)"
                            : "rgba(255,255,255,0.72)",
                          borderRadius: 5,
                          padding: isFull ? "4px 6px" : "2px 4px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <span
                            style={{
                              fontSize: isFull ? 9.5 : 7,
                              fontWeight: 800,
                              backgroundColor: "#e04f33",
                              color: "#ffffff",
                              padding: "0 4px",
                              borderRadius: 3,
                            }}
                          >
                            特性
                          </span>
                          <span
                            style={{
                              fontSize: isFull ? 11.5 : 8.5,
                              fontWeight: 700,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {ab.name}
                          </span>
                        </div>
                        {isFull && (
                          <div
                            style={{ fontSize: 10.5, opacity: 0.85, marginTop: 2, lineHeight: 1.3 }}
                          >
                            {ab.text}
                          </div>
                        )}
                      </div>
                    ))}
                    {card.attacksSummary.slice(0, isFull ? 2 : 1).map((atk) => (
                      <div
                        key={atk.id}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                          backgroundColor: isRuleBox
                            ? "rgba(255,255,255,0.08)"
                            : "rgba(255,255,255,0.72)",
                          borderRadius: 5,
                          padding: isFull ? "5px 7px" : "2px 4px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 4,
                          }}
                        >
                          <div
                            style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0 }}
                          >
                            {(isFull ? atk.cost : atk.cost.slice(0, 3)).map((code, idx) => (
                              <EnergyIcon
                                key={`${atk.id}-${idx}`}
                                code={code}
                                size={isFull ? 14 : 9.5}
                              />
                            ))}
                            <span
                              style={{
                                fontSize: isFull ? 12 : 8.5,
                                fontWeight: 700,
                                marginLeft: 2,
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {atk.name}
                            </span>
                          </div>
                          {atk.damage > 0 && (
                            <span
                              style={{ fontSize: isFull ? 13 : 9, fontWeight: 800, flexShrink: 0 }}
                            >
                              {atk.damage}
                            </span>
                          )}
                        </div>
                        {isFull && atk.text && atk.text !== atk.name && (
                          <div style={{ fontSize: 10.5, opacity: 0.82, lineHeight: 1.3 }}>
                            {atk.text}
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}
                {isFull && (
                  <div
                    style={{
                      marginTop: "auto",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 10,
                      opacity: 0.72,
                      borderTop: "1px solid rgba(148,163,184,0.28)",
                      paddingTop: 4,
                    }}
                  >
                    <span>
                      {card.setCode} #{card.collectorNumber}
                    </span>
                    {card.retreat !== undefined && <span>撤退 {card.retreat}</span>}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Non-occluding In-Play HUD Overlay */}
      {hud &&
        (() => {
          const maxVisibleEnergies = hud.compactHpOnly ? (hud.energyCodes.length > 3 ? 2 : 3) : 5;
          const visibleEnergies = buildVisibleEnergySlots(
            hud.energyCodes,
            hud.energyGroups,
            maxVisibleEnergies,
          );
          const hasFallbackToolBadge =
            Boolean(hud.toolCount) && !(hud.toolPrints && hud.toolPrints.length > 0);
          const hasAttachments = hud.energyCodes.length > 0 || hasFallbackToolBadge;

          return (
            <>
              {/* Top-left red damage counters */}
              {damage > 0 && (
                <div
                  style={{
                    position: "absolute",
                    top: hud.compactHpOnly ? -5 : -6,
                    left: hud.compactHpOnly ? -4 : -5,
                    backgroundColor: "var(--coral)",
                    color: "#ffffff",
                    fontSize: hud.compactHpOnly ? 9 : 10,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    padding: hud.compactHpOnly ? "1px 4px" : "1px 6px",
                    borderRadius: 999,
                    border: "1.5px solid #ffffff",
                    boxShadow: "0 2px 6px rgba(198,61,66,0.45)",
                    lineHeight: 1.25,
                    whiteSpace: "nowrap",
                    pointerEvents: "none",
                    zIndex: 6,
                  }}
                  data-testid="damage-counter"
                >
                  -{damage}
                </div>
              )}

              {/* Top-right Special Conditions corner icons */}
              {hud.statuses && hud.statuses.length > 0 && (
                <div
                  style={{
                    position: "absolute",
                    top: hud.compactHpOnly ? -5 : -6,
                    right: hud.compactHpOnly ? -4 : -5,
                    display: "flex",
                    gap: 2,
                    pointerEvents: "none",
                    zIndex: 6,
                  }}
                >
                  {hud.statuses.map((st) => (
                    <StatusBadgeSvg key={st} status={st} size={hud.compactHpOnly ? 14 : 18} />
                  ))}
                </div>
              )}

              {showRealArtImg ? (
                <div
                  className={`opd-field-hud ${hud.compactHpOnly ? "is-compact" : ""} ${hasAttachments ? "has-attachments" : ""}`.trim()}
                >
                  {damage > 0 || hud.hpBonus || hud.compactHpOnly ? (
                    <span
                      className="opd-current-hp"
                      style={
                        hud.compactHpOnly
                          ? { borderColor: hpBarColor }
                          : hud.hpBonus && hud.hpBonus > 0
                            ? { borderColor: "var(--yellow)" }
                            : undefined
                      }
                    >
                      {hud.remainingHp}
                    </span>
                  ) : null}
                  <div className="opd-hp-bar" title={`HP ${hud.remainingHp}/${hud.maxHp}`}>
                    <div
                      className="opd-hp-fill"
                      style={{ background: hpBarColor, width: `${100 * hpRatio}%` }}
                    />
                  </div>
                  {hasAttachments && (
                    <div className="opd-attachments">
                      {renderEnergySlots(visibleEnergies.slots, hud.compactHpOnly ? 11 : 15, "hud")}
                      {visibleEnergies.overflow > 0 && <span>+{visibleEnergies.overflow}</span>}
                      {hasFallbackToolBadge && (
                        <span
                          style={
                            hud.toolsSuppressed
                              ? {
                                  background: "#63708c",
                                  textDecoration: "line-through",
                                  opacity: 0.9,
                                }
                              : undefined
                          }
                        >
                          {hud.toolsSuppressed
                            ? `道具×${hud.toolCount}(封)`
                            : `道具 ×${hud.toolCount}`}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : hud.compactHpOnly ? (
                <div
                  style={{
                    position: "absolute",
                    left: 2,
                    right: 2,
                    bottom: 2,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 2,
                    zIndex: 6,
                  }}
                >
                  {hud.energyCodes.length > 0 && (
                    <div style={{ display: "flex", alignItems: "center", gap: 1 }}>
                      {renderEnergySlots(visibleEnergies.slots, 11, "be")}
                      {visibleEnergies.overflow > 0 && (
                        <span
                          style={{
                            fontSize: 8,
                            fontWeight: 800,
                            color: "#ffffff",
                            backgroundColor: "rgba(27,42,74,0.8)",
                            borderRadius: 999,
                            padding: "0 3px",
                          }}
                        >
                          +{visibleEnergies.overflow}
                        </span>
                      )}
                    </div>
                  )}
                  <div
                    style={{
                      width: "100%",
                      textAlign: "center",
                      backgroundColor: "rgba(27,42,74,0.82)",
                      backdropFilter: "blur(4px)",
                      color: "#ffffff",
                      fontSize: 10,
                      fontWeight: 800,
                      fontVariantNumeric: "tabular-nums",
                      borderRadius: 6,
                      padding: "1px 0",
                      lineHeight: 1.2,
                      border: `1px solid ${hpBarColor}`,
                    }}
                  >
                    {hud.remainingHp}
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    position: "absolute",
                    left: 4,
                    right: 4,
                    bottom: 4,
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                    zIndex: 6,
                  }}
                >
                  {/* Glass HP bar */}
                  <div
                    style={{
                      backgroundColor: "rgba(27,42,74,0.78)",
                      backdropFilter: "blur(6px)",
                      borderRadius: 6,
                      padding: "2px 5px",
                      border: "1px solid rgba(255,255,255,0.22)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: 9.5,
                        fontWeight: 800,
                        color: "#ffffff",
                        lineHeight: 1.15,
                      }}
                    >
                      <span>
                        HP
                        {hud.hpBonus && hud.hpBonus > 0 ? (
                          <span style={{ color: "var(--yellow)", marginLeft: 2 }}>
                            +{hud.hpBonus}
                          </span>
                        ) : null}
                      </span>
                      <span data-testid="hud-hp-text">
                        {hud.remainingHp}/{hud.maxHp}
                      </span>
                    </div>
                    <div
                      style={{
                        height: 3.5,
                        borderRadius: 999,
                        backgroundColor: "rgba(255,255,255,0.22)",
                        overflow: "hidden",
                        marginTop: 2,
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.round(hpRatio * 100)}%`,
                          height: "100%",
                          backgroundColor: hpBarColor,
                          transition: "width 0.25s ease",
                        }}
                      />
                    </div>
                  </div>

                  {/* Attached SVG Energy Pips & Tool badge */}
                  {(hud.energyCodes.length > 0 || (hud.toolCount ?? 0) > 0) && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 2,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 2,
                          flexWrap: "nowrap",
                        }}
                      >
                        {renderEnergySlots(visibleEnergies.slots, 14, "e")}
                        {visibleEnergies.overflow > 0 && (
                          <span
                            style={{
                              fontSize: 9,
                              fontWeight: 800,
                              color: "#ffffff",
                              backgroundColor: "rgba(27,42,74,0.85)",
                              padding: "0 4px",
                              borderRadius: 999,
                            }}
                          >
                            +{visibleEnergies.overflow}
                          </span>
                        )}
                      </div>
                      {hasFallbackToolBadge && (
                        <span
                          style={{
                            fontSize: 8.5,
                            fontWeight: 800,
                            backgroundColor: hud.toolsSuppressed ? "#63708c" : "#7c4dca",
                            color: "#ffffff",
                            padding: "1px 4px",
                            borderRadius: 4,
                            textDecoration: hud.toolsSuppressed ? "line-through" : "none",
                          }}
                        >
                          {hud.toolsSuppressed ? "道具封" : "道具"}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          );
        })()}
    </div>
  );
}
