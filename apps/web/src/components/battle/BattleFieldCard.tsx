import type { MouseEvent } from "react";
import { CardFace, EnergyIcon, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import {
  buildHudFromProjectedEntity,
  type BattleCatalog,
  type ProjectedEntityShape,
} from "../../utils/battleHud";

export interface AllocationSlotControl {
  count: number;
  canInc: boolean;
  canDec: boolean;
  onInc: () => void;
  onDec: () => void;
}

export interface DamageFloatBadge {
  key: string;
  text: string;
  heal?: boolean;
}

export interface BattleFieldCardProps {
  owner: "self" | "opp";
  slot: number;
  entity: ProjectedEntityShape;
  card: CardPresentation;
  catalog: BattleCatalog;
  width: number;
  isMobile: boolean;
  isTouchInput?: boolean;
  toolsSuppressed: boolean;
  validTarget?: boolean;
  selected?: boolean;
  abilityReady?: boolean;
  aiming?: boolean;
  lungeClass?: string;
  dimmed?: boolean;
  tag?: { label: string; tone: "mint" | "gold" | "blue" | "purple" | "coral" } | null;
  allocation?: AllocationSlotControl | null;
  damageFloat?: DamageFloatBadge | null;
  onClick: () => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onInspectEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined;
  onHoverChange?: ((hovering: boolean) => void) | undefined;
}

export function BattleFieldCard({
  owner,
  slot,
  entity,
  card,
  catalog,
  width,
  isMobile,
  isTouchInput = isMobile,
  toolsSuppressed,
  validTarget = false,
  selected = false,
  abilityReady = false,
  aiming = false,
  lungeClass = "",
  dimmed = false,
  tag = null,
  allocation = null,
  damageFloat = null,
  onClick,
  onZoomCard,
  onInspectEntity,
  onHoverChange,
}: BattleFieldCardProps) {
  const compactBench = isMobile && slot > 0;
  const hud = buildHudFromProjectedEntity(catalog, entity, compactBench, toolsSuppressed);
  const toolPrints = hud.toolPrints ?? [];
  const primaryToolCard = toolPrints.length > 0 ? catalog[toolPrints[0]!] : undefined;
  const hasContinuousFlags =
    Boolean(entity.cannotAttack) ||
    Boolean(entity.cannotRetreat) ||
    Boolean(entity.weaknessOverride);

  const allocDamage = allocation ? allocation.count * 10 : 0;
  const previewRemainingHp = allocation ? Math.max(0, entity.hp - allocDamage) : entity.hp;
  const willKnockOut = Boolean(allocation && allocation.count > 0 && previewRemainingHp <= 0);

  const handleCardClick = () => {
    if (allocation) {
      if (allocation.canInc) allocation.onInc();
      return;
    }
    onClick();
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (allocation && allocation.canDec) {
      event.preventDefault();
      event.stopPropagation();
      allocation.onDec();
    }
  };

  const hitShakeClass = damageFloat && !damageFloat.heal ? "opd-hit-shake" : "";

  return (
    <div
      className={`field-card-slot ${compactBench ? "compact-bench" : ""} ${lungeClass} ${hitShakeClass}`.trim()}
      data-field-slot={owner === "self" ? slot : undefined}
      data-board-owner={owner}
      data-board-slot={slot}
      data-aiming={aiming ? "true" : "false"}
      data-ability-ready={abilityReady ? "true" : "false"}
      onMouseEnter={onHoverChange ? () => onHoverChange(true) : undefined}
      onMouseLeave={onHoverChange ? () => onHoverChange(false) : undefined}
      onContextMenu={handleContextMenu}
    >
      {/* Attached Pokemon Tool corner peek (.tool-peek) */}
      {primaryToolCard && !allocation && (
        <button
          type="button"
          className={`tool-peek ${toolsSuppressed ? "suppressed" : ""}`.trim()}
          data-testid={`tool-peek-${owner}-${slot}`}
          data-card-print-id={primaryToolCard.printId}
          title={toolsSuppressed ? `${primaryToolCard.name}（道具效果失效）` : primaryToolCard.name}
          aria-label={`查看附着道具 · ${primaryToolCard.name}`}
          onClick={(e) => {
            e.stopPropagation();
            if (onInspectEntity) {
              onInspectEntity(owner, slot, primaryToolCard.printId, true);
            } else {
              onZoomCard?.(primaryToolCard);
            }
          }}
        >
          <CardFace card={primaryToolCard} width="100%" density="micro" dimmed={toolsSuppressed} />
          {toolsSuppressed && (
            <span className="tool-peek-lock" data-testid={`tool-peek-lock-${owner}-${slot}`}>
              <UiIcon name="lock" size={10} />
            </span>
          )}
          {toolPrints.length > 1 && (
            <span className="tool-peek-qty" data-testid={`tool-peek-qty-${owner}-${slot}`}>
              ×{toolPrints.length}
            </span>
          )}
        </button>
      )}

      <CardFace
        card={card}
        width={width}
        density={compactBench ? "micro" : "compact"}
        validTarget={validTarget}
        selected={selected}
        abilityReady={abilityReady && !validTarget && !selected}
        dimmed={dimmed}
        hud={hud}
        onClick={handleCardClick}
      />

      {/* In-place damage / heal floating number */}
      {damageFloat && (
        <span
          key={damageFloat.key}
          className={damageFloat.heal ? "field-dmg-float heal" : "field-dmg-float"}
          data-testid={`damage-float-${owner}-${slot}`}
        >
          {damageFloat.text}
        </span>
      )}

      {/* Active-ability ready badge (pure SVG, zero emoji) */}
      {abilityReady && !validTarget && !allocation && !tag && (
        <span
          className="field-ability-pill"
          data-testid={`ability-ready-badge-${slot}`}
          title="此宝可梦有可发动的主动特性"
        >
          <UiIcon name="sparkles" size={isMobile ? 9 : 10} />
          <span>特性</span>
        </span>
      )}

      {/* Contextual mode tag (Rare Candy / Embrace / Evolve Bench / Transfer Source) */}
      {tag && (
        <span
          className={`field-mode-tag tone-${tag.tone}`}
          data-testid={`field-tag-${owner}-${slot}`}
        >
          {tag.label}
        </span>
      )}

      {/* Continuous effect SVG badges (禁攻 / 禁撤 / 弱点改写) */}
      {hasContinuousFlags && !allocation && (
        <div className="field-status-rail" data-testid={`field-continuous-${owner}-${slot}`}>
          {entity.cannotAttack && (
            <span
              className="field-status-chip tone-coral"
              data-testid="status-cannot-attack"
              title="受招式效果限制，下回合无法使用招式"
            >
              <UiIcon name="ban" size={10} />
              {!compactBench && <span>禁攻</span>}
            </span>
          )}
          {entity.cannotRetreat && (
            <span
              className="field-status-chip tone-amber"
              data-testid="status-cannot-retreat"
              title="受效果限制，无法撤退"
            >
              <UiIcon name="anchor" size={10} />
              {!compactBench && <span>禁撤</span>}
            </span>
          )}
          {entity.weaknessOverride && (
            <span
              className="field-status-chip tone-psychic"
              data-testid="status-weakness-override"
              title={`弱点已改写为 ×${entity.weaknessOverride.factor}`}
            >
              <EnergyIcon code={entity.weaknessOverride.attribute} size={11} />
              <span>弱×{entity.weaknessOverride.factor}</span>
            </span>
          )}
        </div>
      )}

      {/* In-place damage counter allocation overlay (Dragapult ex / Hawlucha / Flutter Mane) */}
      {allocation &&
        (isTouchInput ? (
          <div className="alloc-card-overlay mobile" data-testid={`alloc-slot-${slot}`}>
            <span
              className={`alloc-mobile-pill ${allocation.count > 0 ? "has" : ""} ${willKnockOut ? "ko" : ""}`.trim()}
              data-testid={`alloc-mobile-pill-${slot}`}
            >
              {allocation.count > 0 ? (
                willKnockOut ? (
                  <span data-testid={`alloc-ko-badge-${slot}`}>昏厥</span>
                ) : (
                  <span data-testid={`alloc-count-${slot}`}>+{allocDamage}</span>
                )
              ) : (
                <span data-testid={`alloc-count-${slot}`}>0</span>
              )}
            </span>
            {allocation.count > 0 && (
              <button
                type="button"
                className="alloc-mobile-dec"
                aria-label="减少伤害指示物"
                data-testid={`alloc-dec-${slot}`}
                disabled={!allocation.canDec}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (allocation.canDec) allocation.onDec();
                }}
              >
                <UiIcon name="minus" size={12} strokeWidth={2.6} />
              </button>
            )}
          </div>
        ) : (
          <div
            className="alloc-card-overlay"
            data-testid={`alloc-slot-${slot}`}
            onClick={(e) => e.stopPropagation()}
          >
            {allocation.count > 0 && (
              <div className={willKnockOut ? "alloc-preview-badge ko" : "alloc-preview-badge"}>
                {willKnockOut ? (
                  <span data-testid={`alloc-ko-badge-${slot}`}>即将昏厥</span>
                ) : (
                  <span>
                    -{allocDamage} · 剩{previewRemainingHp}
                  </span>
                )}
              </div>
            )}
            <div className="alloc-stepper">
              <button
                type="button"
                aria-label="减少伤害指示物"
                data-testid={`alloc-dec-${slot}`}
                disabled={!allocation.canDec}
                onClick={allocation.onDec}
              >
                <UiIcon name="minus" size={12} />
              </button>
              <strong data-testid={`alloc-count-${slot}`}>{allocation.count}</strong>
              <button
                type="button"
                aria-label="增加伤害指示物"
                data-testid={`alloc-inc-${slot}`}
                disabled={!allocation.canInc}
                onClick={allocation.onInc}
              >
                <UiIcon name="plus" size={12} />
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}
