import { CardFace, EnergyIcon, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import {
  buildHudFromProjectedEntity,
  type BattleCatalog,
  type ProjectedEntityShape,
} from "../../utils/battleHud";
import { EntityAttachmentsList } from "./BattleInspectorAttachments";

function ContinuousEffectChips({ entity }: { entity: ProjectedEntityShape }) {
  if (!entity.cannotAttack && !entity.cannotRetreat && !entity.weaknessOverride) return null;

  return (
    <div className="inspector-effects-row">
      {entity.cannotAttack && (
        <span className="inspector-effect-chip coral">
          <UiIcon name="ban" size={11} />
          下回合无法攻击
        </span>
      )}
      {entity.cannotRetreat && (
        <span className="inspector-effect-chip amber">
          <UiIcon name="anchor" size={11} />
          无法撤退
        </span>
      )}
      {entity.weaknessOverride && (
        <span className="inspector-effect-chip psychic">
          <EnergyIcon code={entity.weaknessOverride.attribute} size={12} />
          弱点改写 ×{entity.weaknessOverride.factor}
        </span>
      )}
    </div>
  );
}

export interface FieldInspectorViewProps {
  card: CardPresentation;
  entity: ProjectedEntityShape | null;
  owner: "self" | "opp";
  slot: number;
  catalog: BattleCatalog;
  isMobile: boolean;
  toolsSuppressed: boolean;
  onZoomCard: (card: CardPresentation) => void;
}

export function FieldInspectorView({
  card,
  entity,
  owner,
  slot,
  catalog,
  isMobile,
  toolsSuppressed,
  onZoomCard,
}: FieldInspectorViewProps) {
  const hud = entity ? buildHudFromProjectedEntity(catalog, entity, false, toolsSuppressed) : null;
  const ownerLabel = owner === "self" ? "我方" : "对手";
  const slotLabel = slot === 0 ? "战斗场" : `备战 ${slot}`;
  const hasDetails = Boolean(entity && (entity.attachments.length > 0 || entity.forms.length > 1));
  const heroWidth = isMobile ? 148 : hasDetails ? 172 : 196;

  return (
    <div className="inspector-stack" data-testid="field-inspector">
      <div className="inspector-card-wrap">
        <CardFace card={card} width={heroWidth} density="full" onClick={() => onZoomCard(card)} />
      </div>

      {hud && entity && (
        <div className="inspector-stat-bar">
          <span>
            {ownerLabel} · {slotLabel}
          </span>
          <strong>
            HP {hud.remainingHp}/{hud.maxHp}
            {hud.hpBonus ? ` (+${hud.hpBonus})` : ""}
          </strong>
          {entity.retreatCost !== undefined && <span>撤退 {entity.retreatCost}</span>}
        </div>
      )}

      {entity && <ContinuousEffectChips entity={entity} />}

      {entity && (
        <EntityAttachmentsList
          entity={entity}
          catalog={catalog}
          toolsSuppressed={toolsSuppressed}
          onZoomCard={onZoomCard}
        />
      )}
    </div>
  );
}

export function EmptyActiveFallback({
  isSpectator,
  oppActiveCard,
  oppActiveEntity,
  catalog,
  isMobile,
  toolsSuppressed,
  onZoomCard,
}: {
  isSpectator: boolean;
  oppActiveCard: CardPresentation | null;
  oppActiveEntity: ProjectedEntityShape | null;
  catalog: BattleCatalog;
  isMobile: boolean;
  toolsSuppressed: boolean;
  onZoomCard: (card: CardPresentation) => void;
}) {
  return (
    <div className="inspector-stack" data-testid="inspector-empty-active">
      <div className="inspector-empty-active-card">
        <div className="inspector-empty-active-hd">
          <UiIcon name="swap" size={14} />
          <strong>我方战斗场空位</strong>
        </div>
        <p>
          {isSpectator
            ? "战斗宝可梦已离场，等待选手从备战区推上宝可梦。"
            : "我方战斗场空位，请从备战区推上宝可梦。"}
        </p>
      </div>
      {oppActiveCard && (
        <FieldInspectorView
          card={oppActiveCard}
          entity={oppActiveEntity}
          owner="opp"
          slot={0}
          catalog={catalog}
          isMobile={isMobile}
          toolsSuppressed={toolsSuppressed}
          onZoomCard={onZoomCard}
        />
      )}
    </div>
  );
}

export function StadiumInspectorView({
  card,
  isMobile,
  toolsSuppressed,
  onZoomCard,
}: {
  card: CardPresentation;
  isMobile: boolean;
  toolsSuppressed: boolean;
  onZoomCard: (card: CardPresentation) => void;
}) {
  return (
    <div className="inspector-stack">
      <div className="inspector-card-wrap">
        <CardFace
          card={card}
          width={isMobile ? 148 : 196}
          density="full"
          onClick={() => onZoomCard(card)}
        />
      </div>
      {toolsSuppressed && (
        <div className="inspector-effects-row">
          <span className="inspector-effect-chip amber">
            <UiIcon name="lock" size={11} />
            双方场上宝可梦道具效果失效
          </span>
        </div>
      )}
    </div>
  );
}
