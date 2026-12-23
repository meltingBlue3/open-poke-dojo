import type { Action, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardFace, EnergyIcon, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import {
  buildHudFromProjectedEntity,
  type BattleCatalog,
  type ProjectedEntityShape,
} from "../../utils/battleHud";
import {
  asLiveEntity,
  describeActionKind,
  getEntityAtSlot,
  type BattlePlayerView,
  type SelectedSubject,
} from "./battleTypes";

export interface BattleInspectorPanelProps {
  isMobile: boolean;
  isSpectator: boolean;
  seat: SeatId;
  view: BattleViewEnvelope["view"];
  selfPlayer: BattlePlayerView;
  oppPlayer: BattlePlayerView;
  catalog: BattleCatalog;
  legalActions: readonly Action[];
  isMyTurn: boolean;
  selected: SelectedSubject;
  hoverPrint: number | null;
  validFieldTargets: Map<number, Action[]>;
  candyEvolveForSelected: boolean;
  multiCardTrainerActions: readonly Extract<Action, { kind: "trainer" }>[];
  onFireAction: (action: Action) => void;
  onOpenCostTray: (cardRef: string) => void;
  onZoomCard: (card: CardPresentation) => void;
}

export function BattleInspectorPanel({
  isMobile,
  isSpectator,
  seat,
  view,
  selfPlayer,
  oppPlayer,
  catalog,
  legalActions,
  isMyTurn,
  selected,
  hoverPrint,
  validFieldTargets,
  candyEvolveForSelected,
  multiCardTrainerActions,
  onFireAction,
  onOpenCostTray,
  onZoomCard,
}: BattleInspectorPanelProps) {
  const toolsSuppressed = Boolean(view.stadium?.toolsSuppressed);

  const renderEntityAttachments = (entity: ProjectedEntityShape) => {
    const tools: { idx: number; printId: number; card: CardPresentation }[] = [];
    const energies: { idx: number; printId: number; card: CardPresentation; units: number }[] = [];

    entity.attachments.forEach((printId, idx) => {
      const card = catalog[printId];
      if (!card) return;
      const role = entity.roles[idx];
      if (role === "pokemon_tool") {
        tools.push({ idx, printId, card });
      } else {
        const units = entity.attachmentEnergyUnits?.[idx] ?? 1;
        energies.push({ idx, printId, card, units });
      }
    });

    const forms = entity.forms
      .flatMap((layer, layerIdx) =>
        layer.map((printId, cardIdx) => ({
          key: `${layerIdx}-${cardIdx}-${printId}`,
          printId,
          card: catalog[printId],
          isTop: layerIdx === entity.forms.length - 1,
        })),
      )
      .filter((x): x is typeof x & { card: CardPresentation } => Boolean(x.card));

    const hasAnything = tools.length > 0 || energies.length > 0 || entity.forms.length > 1;
    if (!hasAnything) return null;

    return (
      <div className="inspector-attachments" data-testid="inspector-attachments">
        {tools.length > 0 && (
          <div className="inspector-att-group">
            <div className="inspector-att-label">
              <span>宝可梦道具 ({tools.length})</span>
              {toolsSuppressed && <em className="att-suppressed-tag">已被竞技场失效</em>}
            </div>
            <div className="inspector-thumb-row">
              {tools.map(({ idx, card }) => (
                <button
                  key={`tool-${idx}`}
                  type="button"
                  className="inspector-thumb-card"
                  data-testid={`inspector-tool-${card.printId}`}
                  onClick={() => onZoomCard(card)}
                >
                  <CardFace card={card} width={48} density="micro" dimmed={toolsSuppressed} />
                  <span>{card.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {energies.length > 0 && (
          <div className="inspector-att-group">
            <div className="inspector-att-label">
              <span>
                已附着能量（{energies.length} 张 · 共提供 {entity.energyUnits.length} 能量）
              </span>
            </div>
            <div className="inspector-thumb-row">
              {energies.map(({ idx, card, units }) => (
                <button
                  key={`energy-${idx}`}
                  type="button"
                  className="inspector-thumb-card"
                  data-testid={`inspector-energy-${card.printId}`}
                  title={`${card.name}（1 张 · 提供 ${units} 能量）`}
                  onClick={() => onZoomCard(card)}
                >
                  <div className="inspector-thumb-wrap">
                    <CardFace card={card} width={48} density="micro" />
                    <span
                      className="inspector-unit-pill"
                      data-testid={`inspector-energy-units-${card.printId}`}
                    >
                      {units}能
                    </span>
                  </div>
                  <span>{card.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {entity.forms.length > 1 && (
          <div className="inspector-att-group">
            <div className="inspector-att-label">
              <UiIcon name="layers" size={12} />
              <span>进化层（{entity.forms.length} 层）</span>
            </div>
            <div className="inspector-evo-chain">
              {forms.map((item, i) => (
                <div key={item.key} className="inspector-evo-step">
                  {i > 0 && <UiIcon name="chevron-right" size={12} color="var(--ink3)" />}
                  <button
                    type="button"
                    className={`inspector-thumb-card compact ${item.isTop ? "top" : ""}`}
                    data-testid={`inspector-form-${item.printId}`}
                    onClick={() => onZoomCard(item.card)}
                  >
                    <CardFace card={item.card} width={42} density="micro" />
                    <span>{item.card.name}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderFieldInspector = (
    card: CardPresentation,
    entity: ProjectedEntityShape | null,
    owner: "self" | "opp",
    slot: number,
  ) => {
    const hud = entity
      ? buildHudFromProjectedEntity(catalog, entity, false, toolsSuppressed)
      : null;
    const ownerLabel = owner === "self" ? "我方" : "对手";
    const slotLabel = slot === 0 ? "战斗场" : `备战 ${slot}`;

    return (
      <div className="inspector-stack" data-testid="field-inspector">
        <div className="inspector-card-wrap">
          <CardFace
            card={card}
            width={isMobile ? 148 : 196}
            density="full"
            onClick={() => onZoomCard(card)}
          />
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

        {/* Active continuous modifiers on this Pokémon */}
        {entity && (entity.cannotAttack || entity.cannotRetreat || entity.weaknessOverride) && (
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
        )}

        {entity && renderEntityAttachments(entity)}
      </div>
    );
  };

  // Hover preview takes priority when nothing is explicitly selected on Desktop
  if (!selected && !isMobile && hoverPrint && catalog[hoverPrint]) {
    return (
      <div className="inspector-stack">
        <div className="inspector-card-wrap">
          <CardFace
            card={catalog[hoverPrint]!}
            width={196}
            density="full"
            onClick={() => onZoomCard(catalog[hoverPrint]!)}
          />
        </div>
      </div>
    );
  }

  // Default to inspecting own Active Pokémon, or show a helpful fallback when Active is empty (KO promote)
  if (!selected) {
    const activeEntity = asLiveEntity(selfPlayer.active);
    const activeCard = activeEntity ? catalog[activeEntity.print] : null;
    if (activeCard) {
      return renderFieldInspector(activeCard, activeEntity, "self", 0);
    }
    const oppActiveEntity = asLiveEntity(oppPlayer.active);
    const oppActiveCard = oppActiveEntity ? catalog[oppActiveEntity.print] : null;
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
        {oppActiveCard && renderFieldInspector(oppActiveCard, oppActiveEntity, "opp", 0)}
      </div>
    );
  }

  const card = catalog[selected.printId];
  if (!card) return null;

  if (selected.kind === "field") {
    const entity = getEntityAtSlot(
      selected.owner === "self" ? selfPlayer : oppPlayer,
      selected.slot,
    );
    return renderFieldInspector(card, entity, selected.owner, selected.slot);
  }

  if (selected.kind === "stadium") {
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

  // Selected Hand Card
  const ref = selected.ref;
  const playAct = legalActions.find((a) => a.kind === "play" && a.card === ref);
  const stadiumAct = legalActions.find((a) => a.kind === "stadium" && a.card === ref);
  const trainerSingle = legalActions.find(
    (a) => a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === ref,
  );
  const hasBoardTargets = validFieldTargets.size > 0 || candyEvolveForSelected;

  const unavailableReason = !isMyTurn
    ? "当前不是你的行动回合"
    : card.category === "energy"
      ? selfPlayer.attached
        ? "本回合已使用过手牌附能额度"
        : "当前场上无合法目标"
      : card.category === "trainer" && card.subtype === "item" && selfPlayer.locks?.items
        ? "受对手效果限制，本回合无法使用物品"
        : card.category === "trainer" && card.subtype === "pokemon_tool" && selfPlayer.locks?.tools
          ? "受对手特性限制，当前无法装备道具"
          : card.category === "trainer" && card.subtype === "supporter"
            ? selfPlayer.supporterUsed
              ? "本回合已使用过支援者"
              : view.turn === 1 && view.firstPlayer === seat
                ? "先攻首回合不能使用支援者"
                : "当前不满足发动条件"
            : card.category === "trainer" && card.subtype === "stadium" && selfPlayer.stadiumPlayed
              ? "本回合已打出过竞技场"
              : card.category === "pokemon" && card.stage !== "basic"
                ? "当前场上没有可进化的目标或刚入场回合无法进化"
                : "当前不满足打出条件";

  const hasAnyAction =
    Boolean(playAct || stadiumAct || trainerSingle) ||
    hasBoardTargets ||
    multiCardTrainerActions.length > 0;

  return (
    <div className="inspector-stack" data-testid="hand-inspector">
      <div className="inspector-card-wrap">
        <CardFace
          card={card}
          width={isMobile ? 148 : 196}
          density="full"
          onClick={() => onZoomCard(card)}
        />
      </div>

      {!isSpectator && (
        <div className="inspector-action-col">
          {playAct && (
            <button
              type="button"
              className="inspector-cta yellow"
              data-testid="action-play-basic-btn"
              onClick={() => onFireAction(playAct)}
            >
              放置到备战区
            </button>
          )}
          {stadiumAct && (
            <button
              type="button"
              className="inspector-cta mint"
              data-testid="action-play-stadium-btn"
              onClick={() => onFireAction(stadiumAct)}
            >
              {describeActionKind("stadium")}
            </button>
          )}
          {trainerSingle && (
            <button
              type="button"
              className="inspector-cta yellow"
              data-testid="action-play-trainer-btn"
              onClick={() => onFireAction(trainerSingle)}
            >
              使用 {card.name}
            </button>
          )}
          {multiCardTrainerActions.length > 0 && (
            <button
              type="button"
              className="inspector-cta yellow"
              data-testid="action-open-cost-tray-btn"
              onClick={() => onOpenCostTray(ref)}
            >
              选择弃置手牌并使用 {card.name}
            </button>
          )}
          {hasBoardTargets && (
            <div className="inspector-board-hint" data-testid="board-direct-hint">
              <UiIcon name="arrow-right" size={13} />
              <span>
                {candyEvolveForSelected
                  ? "点击棋盘上高亮的基础宝可梦进行跳级进化"
                  : "直接点击或拖向棋盘上高亮的宝可梦即可生效"}
              </span>
            </div>
          )}
          {!hasAnyAction && (
            <div className="inspector-disabled-note">暂不可打出 · {unavailableReason}</div>
          )}
        </div>
      )}
    </div>
  );
}

export function BattleLogSection({
  logs,
  filter,
  catalog,
  onChangeFilter,
  onZoomCard,
}: {
  logs: readonly BattleLogEntry[];
  filter: string;
  catalog?: BattleCatalog;
  onChangeFilter: (next: string) => void;
  onZoomCard?: (card: CardPresentation) => void;
}) {
  return (
    <>
      <div className="battle-log-filter">
        <b>日志</b>
        {["全部", "招式", "用牌"].map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={filter === item}
            onClick={() => onChangeFilter(item)}
          >
            {item}
          </button>
        ))}
      </div>
      {[...logs]
        .reverse()
        .filter(
          (log) =>
            filter === "全部" ||
            (filter === "招式"
              ? /宣告攻击|借用 |点伤害|伤害指示物/
              : /使用 |弃置 |展示 |放逐至|收回|交替场上|投掷硬币|互换/
            ).test(log.text),
        )
        .map((log) => (
          <p key={log.id}>
            <b>第 {log.turn} 回合</b>{" "}
            {log.segments && log.segments.length > 0
              ? log.segments.map((seg, idx) => {
                  if (seg.kind === "text") {
                    return <span key={`${log.id}-s-${idx}`}>{seg.text}</span>;
                  }
                  const card = catalog?.[seg.printId];
                  if (!card || !onZoomCard) {
                    return <span key={`${log.id}-s-${idx}`}>{seg.name}</span>;
                  }
                  return (
                    <button
                      key={`${log.id}-s-${idx}`}
                      type="button"
                      className="log-card"
                      data-testid={`log-card-chip-${seg.printId}`}
                      onClick={() => onZoomCard(card)}
                    >
                      {seg.name}
                    </button>
                  );
                })
              : log.text}
          </p>
        ))}
    </>
  );
}
