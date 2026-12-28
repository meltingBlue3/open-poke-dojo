import type { CSSProperties } from "react";
import {
  CardEnergyRow,
  buildVisibleEnergySlots,
  type VisibleEnergyResult,
} from "./CardEnergyRow.js";
import { StatusBadgeSvg } from "./StatusBadgeSvg.js";
import type { CardInPlayHud } from "./cardFaceTypes.js";

const HUD_Z_INDEX = "var(--z-board-hud)";

interface HudMetrics {
  damage: number;
  hpRatio: number;
  hpBarColor: string;
  visibleEnergies: VisibleEnergyResult;
  hasFallbackToolBadge: boolean;
  hasAttachments: boolean;
}

function computeHudMetrics(hud: CardInPlayHud): HudMetrics {
  const damage = Math.max(0, hud.maxHp - hud.remainingHp);
  const hpRatio = hud.maxHp > 0 ? Math.max(0, Math.min(1, hud.remainingHp / hud.maxHp)) : 1;
  const hpBarColor =
    hpRatio > 0.5 ? "var(--mint)" : hpRatio > 0.25 ? "var(--yellow)" : "var(--coral)";
  const maxVisibleEnergies = hud.compactHpOnly ? (hud.energyCodes.length > 3 ? 2 : 3) : 5;
  const visibleEnergies = buildVisibleEnergySlots(
    hud.energyCodes,
    hud.energyGroups,
    maxVisibleEnergies,
  );
  const hasToolPrints = Boolean(hud.toolPrints && hud.toolPrints.length > 0);
  const hasFallbackToolBadge = Boolean(hud.toolCount) && !hasToolPrints;
  const hasAttachments = hud.energyCodes.length > 0 || hasFallbackToolBadge;

  return {
    damage,
    hpRatio,
    hpBarColor,
    visibleEnergies,
    hasFallbackToolBadge,
    hasAttachments,
  };
}

function resolveCurrentHpStyle(hud: CardInPlayHud, hpBarColor: string): CSSProperties | undefined {
  if (hud.compactHpOnly) return { borderColor: hpBarColor };
  if (hud.hpBonus && hud.hpBonus > 0) return { borderColor: "var(--yellow)" };
  return undefined;
}

function DamageAndStatusBadges({ hud, damage }: { hud: CardInPlayHud; damage: number }) {
  const compact = Boolean(hud.compactHpOnly);
  return (
    <>
      {damage > 0 && (
        <div
          style={{
            position: "absolute",
            top: compact ? -5 : -6,
            left: compact ? -4 : -5,
            backgroundColor: "var(--coral)",
            color: "#ffffff",
            fontSize: compact ? 9 : 10,
            fontWeight: 800,
            fontVariantNumeric: "tabular-nums",
            padding: compact ? "1px 4px" : "1px 6px",
            borderRadius: 999,
            border: "1.5px solid #ffffff",
            boxShadow: "0 2px 6px rgba(198,61,66,0.45)",
            lineHeight: 1.25,
            whiteSpace: "nowrap",
            pointerEvents: "none",
            zIndex: HUD_Z_INDEX,
          }}
          data-testid="damage-counter"
        >
          -{damage}
        </div>
      )}

      {hud.statuses && hud.statuses.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: compact ? -5 : -6,
            right: compact ? -4 : -5,
            display: "flex",
            gap: 2,
            pointerEvents: "none",
            zIndex: HUD_Z_INDEX,
          }}
        >
          {hud.statuses.map((st) => (
            <StatusBadgeSvg key={st} status={st} size={compact ? 14 : 18} />
          ))}
        </div>
      )}
    </>
  );
}

function RealArtHud({ hud, metrics }: { hud: CardInPlayHud; metrics: HudMetrics }) {
  const { damage, hpRatio, hpBarColor, visibleEnergies, hasFallbackToolBadge, hasAttachments } =
    metrics;
  const showCurrentHp = damage > 0 || Boolean(hud.hpBonus) || Boolean(hud.compactHpOnly);
  const hudClassName =
    `opd-field-hud ${hud.compactHpOnly ? "is-compact" : ""} ${hasAttachments ? "has-attachments" : ""}`.trim();
  const suppressedStyle: CSSProperties | undefined = hud.toolsSuppressed
    ? { background: "#63708c", textDecoration: "line-through", opacity: 0.9 }
    : undefined;
  const toolLabel = hud.toolsSuppressed ? `道具×${hud.toolCount}(封)` : `道具 ×${hud.toolCount}`;

  return (
    <div className={hudClassName}>
      {showCurrentHp && (
        <span className="opd-current-hp" style={resolveCurrentHpStyle(hud, hpBarColor)}>
          {hud.remainingHp}
        </span>
      )}
      <div className="opd-hp-bar" title={`HP ${hud.remainingHp}/${hud.maxHp}`}>
        <div
          className="opd-hp-fill"
          style={{ background: hpBarColor, width: `${100 * hpRatio}%` }}
        />
      </div>
      {hasAttachments && (
        <div className="opd-attachments">
          <CardEnergyRow
            slots={visibleEnergies.slots}
            iconSize={hud.compactHpOnly ? 11 : 15}
            keyPrefix="hud"
          />
          {visibleEnergies.overflow > 0 && <span>+{visibleEnergies.overflow}</span>}
          {hasFallbackToolBadge && <span style={suppressedStyle}>{toolLabel}</span>}
        </div>
      )}
    </div>
  );
}

function CompactFallbackHud({ hud, metrics }: { hud: CardInPlayHud; metrics: HudMetrics }) {
  const { hpBarColor, visibleEnergies } = metrics;

  return (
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
        zIndex: HUD_Z_INDEX,
      }}
    >
      {hud.energyCodes.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 1 }}>
          <CardEnergyRow slots={visibleEnergies.slots} iconSize={11} keyPrefix="be" />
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
  );
}

function FullFallbackHud({ hud, metrics }: { hud: CardInPlayHud; metrics: HudMetrics }) {
  const { hpRatio, hpBarColor, visibleEnergies, hasFallbackToolBadge } = metrics;
  const showAttachmentsRow = hud.energyCodes.length > 0 || (hud.toolCount ?? 0) > 0;

  return (
    <div
      style={{
        position: "absolute",
        left: 4,
        right: 4,
        bottom: 4,
        display: "flex",
        flexDirection: "column",
        gap: 3,
        zIndex: HUD_Z_INDEX,
      }}
    >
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
              <span style={{ color: "var(--yellow)", marginLeft: 2 }}>+{hud.hpBonus}</span>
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

      {showAttachmentsRow && (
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
            <CardEnergyRow slots={visibleEnergies.slots} iconSize={14} keyPrefix="e" />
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
  );
}

export interface CardHudOverlayProps {
  hud: CardInPlayHud;
  showRealArtImg: boolean;
}

export function CardHudOverlay({ hud, showRealArtImg }: CardHudOverlayProps) {
  const metrics = computeHudMetrics(hud);

  return (
    <>
      <DamageAndStatusBadges hud={hud} damage={metrics.damage} />
      {showRealArtImg ? (
        <RealArtHud hud={hud} metrics={metrics} />
      ) : hud.compactHpOnly ? (
        <CompactFallbackHud hud={hud} metrics={metrics} />
      ) : (
        <FullFallbackHud hud={hud} metrics={metrics} />
      )}
    </>
  );
}
