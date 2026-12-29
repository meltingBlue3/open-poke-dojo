import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import { resolveCardArtUrl } from "./cardArt.js";
import { CardFallbackSurface } from "./CardFallbackBody.js";
import { CardHudOverlay, DamageAndStatusBadges } from "./CardHudOverlay.js";
import { getAttributeMeta } from "./EnergyIcon.js";
import {
  getTrainerMeta,
  type CardDensity,
  type CardFaceProps,
  type CardInPlayHud,
  type CardPresentation,
  type TrainerMeta,
} from "./cardFaceTypes.js";

export type {
  CardEnergyGroup,
  CardFaceProps,
  CardInPlayHud,
  CardPresentation,
} from "./cardFaceTypes.js";

function resolveCardArt(
  card: CardPresentation,
  width: number | string,
  density: CardDensity,
  artBaseUrl: string | undefined,
): string | null {
  if (card.artPrintId === null) return null;
  const preferThumbnail =
    density !== "full" &&
    (typeof width === "number" ? width <= 160 : density === "micro" || density === "compact");
  return resolveCardArtUrl(card.artPrintId ?? card.printId, artBaseUrl, preferThumbnail);
}

function resolveFrameBg(
  card: CardPresentation,
  isRuleBox: boolean,
  trainerMeta: TrainerMeta | null,
): string {
  const attr = getAttributeMeta(card.attribute);
  if (card.category === "energy") return attr.hex;
  if (card.category === "trainer") return trainerMeta!.bg;
  return isRuleBox ? "#1c2842" : attr.lightHex;
}

function resolveBorderColor(
  selected: boolean,
  validTarget: boolean,
  playable: boolean,
  isRuleBox: boolean,
): string {
  if (selected) return "var(--blue)";
  if (validTarget) return "var(--mint)";
  if (playable) return "var(--yellow)";
  return isRuleBox ? "#ffc93c" : "#dce4f0";
}

function buildCardClassName(params: {
  validTarget: boolean;
  playable: boolean;
  abilityReady: boolean;
  hasClick: boolean;
  hud: CardInPlayHud | undefined;
  className: string;
}): string {
  const { validTarget, playable, abilityReady, hasClick, hud, className } = params;
  const stateClass = validTarget
    ? "opd-target-pulse"
    : playable
      ? "opd-playable-glow"
      : abilityReady
        ? "opd-ability-ready"
        : "";
  const interactiveClass = hasClick ? "opd-card-interactive" : "";
  const evoDepth = hud?.evolutionDepth ?? 1;
  const evoClass = evoDepth >= 3 ? "has-evo has-evo2" : evoDepth >= 2 ? "has-evo" : "";
  const condClasses = [
    hud?.statuses?.includes("sleep") ? "cond-sleep" : "",
    hud?.statuses?.includes("paralysis") ? "cond-paralysis" : "",
    hud?.statuses?.includes("confusion") ? "cond-confusion" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return `opd-card-face ${stateClass} ${interactiveClass} ${evoClass} ${condClasses} ${className}`.trim();
}

function buildOuterStyle(params: {
  width: number | string;
  isMicro: boolean;
  evoDepth: number;
  frameBg: string;
  borderColor: string;
  borderWidth: number;
  selected: boolean;
  hasHud: boolean;
  dimmed: boolean;
  hasClick: boolean;
  isRuleBoxPokemon: boolean;
  style: CSSProperties | undefined;
}): CSSProperties {
  const {
    width,
    isMicro,
    evoDepth,
    frameBg,
    borderColor,
    borderWidth,
    selected,
    hasHud,
    dimmed,
    hasClick,
    isRuleBoxPokemon,
    style,
  } = params;

  const border = borderWidth ? `${borderWidth}px solid ${borderColor}` : "none";

  return {
    width,
    aspectRatio: "1 / 1.3967",
    borderRadius: isMicro ? 6 : 10,
    position: "relative",
    isolation: evoDepth >= 2 ? "isolate" : undefined,
    backgroundColor: evoDepth >= 2 ? "transparent" : frameBg,
    border,
    boxShadow: selected
      ? "0 0 0 3px rgba(47,128,237,0.34), 0 8px 20px rgba(27,42,74,0.22)"
      : "0 4px 12px rgba(27,42,74,0.16)",
    overflow: hasHud ? "visible" : "hidden",
    userSelect: "none",
    opacity: dimmed ? 0.52 : 1,
    cursor: hasClick ? "pointer" : "default",
    color: isRuleBoxPokemon ? "#f8fafc" : "#1b2a4a",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--font-sans)",
    ...style,
  };
}

function resolveAriaLabel(card: CardPresentation, hud: CardInPlayHud | undefined): string {
  return hud ? `${card.name}，剩余 HP ${hud.remainingHp}/${hud.maxHp}` : card.name;
}

function normalizeCardFaceProps(props: CardFaceProps) {
  return {
    width: props.width ?? "100%",
    density: props.density ?? "medium",
    playable: props.playable ?? false,
    selected: props.selected ?? false,
    validTarget: props.validTarget ?? false,
    abilityReady: props.abilityReady ?? false,
    dimmed: props.dimmed ?? false,
    className: props.className ?? "",
  };
}

export function CardFace(props: CardFaceProps) {
  const { card, hud, artBaseUrl, onClick, style } = props;
  const { width, density, playable, selected, validTarget, abilityReady, dimmed, className } =
    normalizeCardFaceProps(props);

  const artUrl = resolveCardArt(card, width, density, artBaseUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [artUrl]);

  const isRuleBox = card.ruleTags.length > 0;
  const trainerMeta = card.category === "trainer" ? getTrainerMeta(card.subtype) : null;
  const frameBg = resolveFrameBg(card, isRuleBox, trainerMeta);
  const borderColor = resolveBorderColor(selected, validTarget, playable, isRuleBox);
  const showRealArtImg = Boolean(artUrl && !imgFailed);
  const evoDepth = hud?.evolutionDepth ?? 1;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  };

  const borderWidth = selected || validTarget ? 2.5 : showRealArtImg ? 0 : 2;
  const hpLayer = hud && <CardHudOverlay hud={hud} showRealArtImg={showRealArtImg} />;
  const face = (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? resolveAriaLabel(card, hud) : undefined}
      onClick={onClick}
      onKeyDown={onClick ? handleKeyDown : undefined}
      className={buildCardClassName({
        validTarget,
        playable,
        abilityReady,
        hasClick: Boolean(onClick),
        hud,
        className,
      })}
      style={buildOuterStyle({
        width,
        isMicro: density === "micro",
        evoDepth,
        frameBg,
        borderColor,
        borderWidth,
        selected,
        hasHud: Boolean(hud),
        dimmed,
        hasClick: Boolean(onClick),
        isRuleBoxPokemon: isRuleBox && card.category === "pokemon",
        style,
      })}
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
        ) : (
          <CardFallbackSurface
            card={card}
            density={density}
            isRuleBox={isRuleBox}
            trainerMeta={trainerMeta}
          />
        )}
      </div>

      {hud && <DamageAndStatusBadges hud={hud} />}
      {!props.separateHpLayer && hpLayer}
    </div>
  );
  if (!props.separateHpLayer || !hpLayer) return face;
  // A tilted or evolved card creates a stacking context below the attached tool.
  return (
    <>
      {face}
      <div className="opd-hp-layer" style={{ inset: borderWidth, opacity: dimmed ? 0.52 : 1 }}>
        {hpLayer}
      </div>
    </>
  );
}
