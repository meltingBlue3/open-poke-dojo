import { EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import type { ProjectedEntityShape } from "../../utils/battleHud";

export interface DamageFloatBadge {
  key: string;
  text: string;
  heal?: boolean;
  delay?: number;
  shake?: boolean;
}

export interface FieldModeTag {
  label: string;
  tone: "mint" | "gold" | "blue" | "purple" | "coral";
}

export interface BattleFieldStatusBadgesProps {
  owner: "self" | "opp";
  slot: number;
  entity: ProjectedEntityShape;
  isMobile: boolean;
  compactBench: boolean;
  hasAllocation: boolean;
  validTarget: boolean;
  abilityReady: boolean;
  tag: FieldModeTag | null;
  damageFloat: DamageFloatBadge | null;
}

function ContinuousStatusRail({
  owner,
  slot,
  entity,
  compactBench,
}: {
  owner: "self" | "opp";
  slot: number;
  entity: ProjectedEntityShape;
  compactBench: boolean;
}) {
  return (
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
  );
}

export function BattleFieldStatusBadges({
  owner,
  slot,
  entity,
  isMobile,
  compactBench,
  hasAllocation,
  validTarget,
  abilityReady,
  tag,
  damageFloat,
}: BattleFieldStatusBadgesProps) {
  const showAbility = !hasAllocation && !tag;
  const showReady = showAbility && abilityReady && !validTarget;
  const used = entity.usedAbilityNames ?? [];
  const hasContinuousFlags =
    Boolean(entity.cannotAttack) ||
    Boolean(entity.cannotRetreat) ||
    Boolean(entity.weaknessOverride);

  return (
    <>
      {damageFloat && (
        <span
          key={damageFloat.key}
          className={damageFloat.heal ? "field-dmg-float heal" : "field-dmg-float"}
          data-testid={`damage-float-${owner}-${slot}`}
        >
          {damageFloat.text}
        </span>
      )}

      {showReady && (
        <span
          className="field-ability-pill"
          data-testid={`ability-ready-badge-${slot}`}
          title="此宝可梦有可发动的主动特性"
        >
          <UiIcon name="sparkles" size={isMobile ? 9 : 10} />
          <span>特性</span>
        </span>
      )}

      {showAbility && used.length > 0 && (
        <span
          className={`field-ability-pill used${showReady ? " alongside" : ""}`}
          data-testid={`ability-used-badge-${owner}-${slot}`}
          title={`本回合已用：${used.join("、")}`}
        >
          <UiIcon name="check" size={isMobile ? 9 : 10} />
          <span>已用</span>
        </span>
      )}

      {tag && (
        <span
          className={`field-mode-tag tone-${tag.tone}`}
          data-testid={`field-tag-${owner}-${slot}`}
        >
          {tag.label}
        </span>
      )}

      {hasContinuousFlags && !hasAllocation && (
        <ContinuousStatusRail
          owner={owner}
          slot={slot}
          entity={entity}
          compactBench={compactBench}
        />
      )}
    </>
  );
}
