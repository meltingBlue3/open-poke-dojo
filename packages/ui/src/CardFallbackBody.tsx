import { CardArtworkSvg } from "./CardArtworkSvg.js";
import { CardFallbackDetails } from "./CardFallbackDetails.js";
import { EnergyIcon } from "./EnergyIcon.js";
import {
  STAGE_LABEL,
  type CardDensity,
  type CardPresentation,
  type TrainerMeta,
} from "./cardFaceTypes.js";

const ENERGY_METRICS: Record<
  CardDensity,
  { padding: string; titleSize: number; iconSize: number; badgeSize: number }
> = {
  micro: { padding: "4px 3px", titleSize: 8, iconSize: 22, badgeSize: 7 },
  compact: { padding: "8px 6px", titleSize: 9, iconSize: 30, badgeSize: 8 },
  medium: { padding: "8px 6px", titleSize: 10.5, iconSize: 38, badgeSize: 8 },
  full: { padding: "8px 6px", titleSize: 14, iconSize: 66, badgeSize: 11 },
};

const HEADER_METRICS: Record<
  CardDensity,
  { padding: string; badgeSize: number; nameSize: number; hpSize: number; iconSize: number }
> = {
  micro: { padding: "2px 3px", badgeSize: 7.5, nameSize: 8.5, hpSize: 8, iconSize: 10 },
  compact: { padding: "4px 6px 2px", badgeSize: 7.5, nameSize: 9.5, hpSize: 9, iconSize: 11 },
  medium: { padding: "4px 6px 2px", badgeSize: 7.5, nameSize: 10.5, hpSize: 10, iconSize: 13 },
  full: { padding: "7px 10px 4px", badgeSize: 10, nameSize: 15, hpSize: 14, iconSize: 18 },
};

const ART_METRICS: Record<
  CardDensity,
  { margin: string; borderRadius: number; flex: string; tagSize: number }
> = {
  micro: { margin: "2px 3px", borderRadius: 4, flex: "1 1 auto", tagSize: 7.5 },
  compact: { margin: "2px 5px 4px", borderRadius: 6, flex: "1 1 auto", tagSize: 7.5 },
  medium: { margin: "2px 5px 4px", borderRadius: 6, flex: "0 0 44%", tagSize: 7.5 },
  full: { margin: "3px 10px 6px", borderRadius: 6, flex: "0 0 44%", tagSize: 10 },
};

function EnergyFallbackFace({ card, density }: { card: CardPresentation; density: CardDensity }) {
  const m = ENERGY_METRICS[density];
  const isFull = density === "full";

  return (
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
          padding: m.padding,
        }}
      >
        <span
          style={{
            fontSize: m.titleSize,
            fontWeight: 700,
            color: "#ffffff",
            textShadow: "0 1px 4px rgba(17,29,54,0.65)",
            textAlign: "center",
            lineHeight: 1.15,
          }}
        >
          {card.name}
        </span>
        <EnergyIcon code={card.attribute ?? 11} size={m.iconSize} />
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
            fontSize: m.badgeSize,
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
  );
}

function CardFallbackHeader({
  card,
  density,
  isRuleBox,
  trainerMeta,
}: {
  card: CardPresentation;
  density: CardDensity;
  isRuleBox: boolean;
  trainerMeta: TrainerMeta | null;
}) {
  const m = HEADER_METRICS[density];
  const isMicro = density === "micro";
  const isTrainer = card.category === "trainer";
  const headerBg = isTrainer
    ? trainerMeta!.bar
    : isRuleBox
      ? "linear-gradient(90deg, rgba(255,201,60,0.22), rgba(47,128,237,0.18))"
      : "rgba(255,255,255,0.68)";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 3,
        padding: m.padding,
        background: headerBg,
        color: isTrainer ? "#ffffff" : undefined,
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 3, minWidth: 0 }}>
        {!isMicro && card.category === "pokemon" && card.stage && (
          <span
            style={{
              fontSize: m.badgeSize,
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
        {!isMicro && isTrainer && trainerMeta && (
          <span
            style={{
              fontSize: m.badgeSize,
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
            fontSize: m.nameSize,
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
              fontSize: m.hpSize,
              fontWeight: 800,
              color: isRuleBox ? "#ffc93c" : "#1b2a4a",
            }}
          >
            {card.hp}
          </span>
          <EnergyIcon code={card.attribute ?? 11} size={m.iconSize} />
        </div>
      )}
    </div>
  );
}

function CardFallbackArtFrame({
  card,
  density,
  isRuleBox,
}: {
  card: CardPresentation;
  density: CardDensity;
  isRuleBox: boolean;
}) {
  const m = ART_METRICS[density];

  return (
    <div
      style={{
        margin: m.margin,
        borderRadius: m.borderRadius,
        overflow: "hidden",
        border: `1.5px solid ${isRuleBox ? "rgba(255,201,60,0.65)" : "rgba(255,255,255,0.85)"}`,
        flex: m.flex,
        position: "relative",
        minHeight: 0,
      }}
    >
      <CardArtworkSvg card={card} />
      {card.ruleTags.length > 0 && density !== "micro" && (
        <span
          style={{
            position: "absolute",
            right: 4,
            bottom: 4,
            fontSize: m.tagSize,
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
  );
}

export interface CardFallbackSurfaceProps {
  card: CardPresentation;
  density: CardDensity;
  isRuleBox: boolean;
  trainerMeta: TrainerMeta | null;
}

export function CardFallbackSurface({
  card,
  density,
  isRuleBox,
  trainerMeta,
}: CardFallbackSurfaceProps) {
  if (card.category === "energy") {
    return <EnergyFallbackFace card={card} density={density} />;
  }

  const isCompact = density === "micro" || density === "compact";
  const isFull = density === "full";

  return (
    <>
      <CardFallbackHeader
        card={card}
        density={density}
        isRuleBox={isRuleBox}
        trainerMeta={trainerMeta}
      />
      <CardFallbackArtFrame card={card} density={density} isRuleBox={isRuleBox} />
      {!isCompact && <CardFallbackDetails card={card} isFull={isFull} isRuleBox={isRuleBox} />}
    </>
  );
}
