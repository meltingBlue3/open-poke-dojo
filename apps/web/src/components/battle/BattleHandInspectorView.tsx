import type { Action, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import { describeActionKind } from "./logic/actions";
import type { BattlePlayerView } from "./logic/models";

function resolveTrainerUnavailableReason(
  card: CardPresentation,
  selfPlayer: BattlePlayerView,
  seat: SeatId,
  view: BattleViewEnvelope["view"],
): string {
  if (card.subtype === "item" && selfPlayer.locks?.items) {
    return "受对手效果限制，本回合无法使用物品";
  }
  if (card.subtype === "pokemon_tool" && selfPlayer.locks?.tools) {
    return "受对手特性限制，当前无法装备道具";
  }
  if (card.subtype === "supporter") {
    if (selfPlayer.supporterUsed) return "本回合已使用过支援者";
    if (view.turn === 1 && view.firstPlayer === seat) return "先攻首回合不能使用支援者";
    return "当前不满足发动条件";
  }
  if (card.subtype === "stadium" && selfPlayer.stadiumPlayed) {
    return "本回合已打出过竞技场";
  }
  return "当前不满足打出条件";
}

export function resolveHandUnavailableReason(params: {
  isMyTurn: boolean;
  card: CardPresentation;
  selfPlayer: BattlePlayerView;
  seat: SeatId;
  view: BattleViewEnvelope["view"];
}): string {
  const { isMyTurn, card, selfPlayer, seat, view } = params;
  if (!isMyTurn) return "当前不是你的行动回合";
  if (card.category === "energy") {
    return selfPlayer.attached ? "本回合已使用过手牌附能额度" : "当前场上无合法目标";
  }
  if (card.category === "trainer") {
    return resolveTrainerUnavailableReason(card, selfPlayer, seat, view);
  }
  if (card.category === "pokemon" && card.stage !== "basic") {
    return "当前场上没有可进化的目标或刚入场回合无法进化";
  }
  return "当前不满足打出条件";
}

export interface HandInspectorViewProps {
  card: CardPresentation;
  cardRef: string;
  isMobile: boolean;
  isSpectator: boolean;
  seat: SeatId;
  view: BattleViewEnvelope["view"];
  selfPlayer: BattlePlayerView;
  legalActions: readonly Action[];
  isMyTurn: boolean;
  validFieldTargets: Map<number, Action[]>;
  candyEvolveForSelected: boolean;
  multiCardTrainerActions: readonly Extract<Action, { kind: "trainer" }>[];
  onFireAction: (action: Action) => void;
  onOpenCostTray: (cardRef: string) => void;
  onZoomCard: (card: CardPresentation) => void;
}

export function HandInspectorView({
  card,
  cardRef,
  isMobile,
  isSpectator,
  seat,
  view,
  selfPlayer,
  legalActions,
  isMyTurn,
  validFieldTargets,
  candyEvolveForSelected,
  multiCardTrainerActions,
  onFireAction,
  onOpenCostTray,
  onZoomCard,
}: HandInspectorViewProps) {
  const playAct = legalActions.find((a) => a.kind === "play" && a.card === cardRef);
  const stadiumAct = legalActions.find((a) => a.kind === "stadium" && a.card === cardRef);
  const trainerSingle = legalActions.find(
    (a) => a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === cardRef,
  );
  const hasBoardTargets = validFieldTargets.size > 0 || candyEvolveForSelected;
  const hasAnyAction =
    Boolean(playAct || stadiumAct || trainerSingle) ||
    hasBoardTargets ||
    multiCardTrainerActions.length > 0;
  const unavailableReason = hasAnyAction
    ? ""
    : resolveHandUnavailableReason({ isMyTurn, card, selfPlayer, seat, view });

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
              onClick={() => onOpenCostTray(cardRef)}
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
