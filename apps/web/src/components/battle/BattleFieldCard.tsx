import type { CSSProperties, MouseEvent } from "react";
import { CardFace, type CardPresentation } from "@open-poke-dojo/ui";
import {
  buildHudFromProjectedEntity,
  type BattleCatalog,
  type ProjectedEntityShape,
} from "../../utils/battleHud";
import {
  BattleFieldAllocationOverlay,
  type AllocationSlotControl,
} from "./BattleFieldAllocationOverlay";
import {
  BattleFieldStatusBadges,
  type DamageFloatBadge,
  type FieldModeTag,
} from "./BattleFieldStatusBadges";
import { BattleFieldToolPeek } from "./BattleFieldToolPeek";

export type { AllocationSlotControl } from "./BattleFieldAllocationOverlay";
export type { DamageFloatBadge } from "./BattleFieldStatusBadges";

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
  tag?: FieldModeTag | null;
  allocation?: AllocationSlotControl | null;
  damageFloat?: DamageFloatBadge | null;
  onClick: () => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onInspectEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: string, isToolPeek?: boolean) => void)
    | undefined;
  onHoverChange?: ((hovering: boolean) => void) | undefined;
}

function normalizeFieldCardProps(props: BattleFieldCardProps) {
  return {
    isTouchInput: props.isTouchInput ?? props.isMobile,
    validTarget: props.validTarget ?? false,
    selected: props.selected ?? false,
    abilityReady: props.abilityReady ?? false,
    aiming: props.aiming ?? false,
    lungeClass: props.lungeClass ?? "",
    dimmed: props.dimmed ?? false,
    tag: props.tag ?? null,
    allocation: props.allocation ?? null,
    damageFloat: props.damageFloat ?? null,
  };
}

function computeAllocationPreview(entityHp: number, allocation: AllocationSlotControl | null) {
  if (!allocation) {
    return { allocDamage: 0, previewRemainingHp: entityHp, willKnockOut: false };
  }
  const allocDamage = allocation.count * 10;
  const previewRemainingHp = Math.max(0, entityHp - allocDamage);
  return {
    allocDamage,
    previewRemainingHp,
    willKnockOut: allocation.count > 0 && previewRemainingHp <= 0,
  };
}

function buildSlotClassName(
  compactBench: boolean,
  lungeClass: string,
  damageFloat: DamageFloatBadge | null,
): string {
  const hitShakeClass =
    damageFloat && !damageFloat.heal && damageFloat.shake !== false ? "opd-hit-shake" : "";
  return `field-card-slot ${compactBench ? "compact-bench" : ""} ${lungeClass} ${hitShakeClass}`.trim();
}

export function BattleFieldCard(props: BattleFieldCardProps) {
  const {
    owner,
    slot,
    entity,
    card,
    catalog,
    width,
    isMobile,
    toolsSuppressed,
    onClick,
    onZoomCard,
    onInspectEntity,
    onHoverChange,
  } = props;
  const {
    isTouchInput,
    validTarget,
    selected,
    abilityReady,
    aiming,
    lungeClass,
    dimmed,
    tag,
    allocation,
    damageFloat,
  } = normalizeFieldCardProps(props);

  const compactBench = isMobile && slot > 0;
  const hud = buildHudFromProjectedEntity(catalog, entity, compactBench, toolsSuppressed);
  const toolPrints = hud.toolPrints ?? [];
  const primaryToolCard = toolPrints.length > 0 ? catalog[toolPrints[0]!] : undefined;
  const { allocDamage, previewRemainingHp, willKnockOut } = computeAllocationPreview(
    entity.hp,
    allocation,
  );

  const handleCardClick = () => {
    if (allocation) {
      if (allocation.canInc) allocation.onInc();
      return;
    }
    onClick();
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (allocation?.canDec) {
      event.preventDefault();
      event.stopPropagation();
      allocation.onDec();
    }
  };

  return (
    <div
      className={buildSlotClassName(compactBench, lungeClass, damageFloat)}
      style={{ "--impact-delay": `${damageFloat?.delay ?? 0}ms` } as CSSProperties}
      data-field-slot={owner === "self" ? slot : undefined}
      data-board-owner={owner}
      data-board-slot={slot}
      data-aiming={aiming ? "true" : "false"}
      data-ability-ready={abilityReady ? "true" : "false"}
      onMouseEnter={onHoverChange ? () => onHoverChange(true) : undefined}
      onMouseLeave={onHoverChange ? () => onHoverChange(false) : undefined}
      onContextMenu={handleContextMenu}
    >
      {primaryToolCard && !allocation && (
        <BattleFieldToolPeek
          owner={owner}
          slot={slot}
          toolCard={primaryToolCard}
          toolCount={toolPrints.length}
          toolsSuppressed={toolsSuppressed}
          onZoomCard={onZoomCard}
          onInspectEntity={onInspectEntity}
        />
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
        separateHpLayer={Boolean(primaryToolCard) && !allocation}
        onClick={handleCardClick}
      />

      <BattleFieldStatusBadges
        owner={owner}
        slot={slot}
        entity={entity}
        isMobile={isMobile}
        compactBench={compactBench}
        hasAllocation={Boolean(allocation)}
        validTarget={validTarget}
        abilityReady={abilityReady}
        tag={tag}
        damageFloat={damageFloat}
      />

      {allocation && (
        <BattleFieldAllocationOverlay
          slot={slot}
          isTouchInput={isTouchInput}
          allocation={allocation}
          currentHp={entity.hp}
          allocDamage={allocDamage}
          previewRemainingHp={previewRemainingHp}
          willKnockOut={willKnockOut}
        />
      )}
    </div>
  );
}
