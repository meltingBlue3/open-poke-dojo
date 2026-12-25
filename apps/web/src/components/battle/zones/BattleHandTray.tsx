import layers from "../../screenLayers.module.css";
import { CardBackSvg, CardFace, UiIcon } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { BattlePlayerView, BoardInteractionMode, SelectedSubject } from "../battleTypes";
import { useHandScroll } from "./useHandScroll";

export function BattleHandTray({
  isMobile,
  isTouchInput = isMobile,
  isSpectator,
  selfPlayer,
  catalog,
  cardBackId,
  handW,
  handStep,
  mode,
  selected,
  dragRef,
  playableHandRefs,
  candyStage2HandRefs,
  onSelectHandCard,
}: {
  isMobile: boolean;
  isTouchInput?: boolean;
  isSpectator: boolean;
  selfPlayer: BattlePlayerView;
  catalog: BattleCatalog;
  cardBackId: string;
  handW: number;
  handStep: number;
  mode: BoardInteractionMode;
  selected: SelectedSubject;
  dragRef: string | null;
  playableHandRefs: ReadonlySet<string>;
  candyStage2HandRefs: ReadonlySet<string>;
  onSelectHandCard: (ref: string, printId: number) => void;
}) {
  const candyMode = mode.kind === "candy" ? mode : null;
  const inCandyStage2Step = candyMode !== null && candyMode.targetSlot !== null;
  const { scrollEdges, scrollRef, scrollHandBy } = useHandScroll(
    selfPlayer.handCount,
    handW,
    handStep,
  );
  return (
    <div
      className={`table-hand ${scrollEdges.left ? "can-scroll-left" : ""} ${scrollEdges.right ? "can-scroll-right" : ""}`.trim()}
    >
      {!isTouchInput && scrollEdges.left && (
        <button
          type="button"
          className="hand-scroll-btn left"
          data-testid="hand-scroll-left-btn"
          aria-label="向左滚动手牌"
          onClick={() => scrollHandBy(-1)}
        >
          <UiIcon name="chevron-left" size={16} />
        </button>
      )}
      <div ref={scrollRef} data-testid="player-hand" className="hand-scroll">
        <div className="hand-track">
          {isSpectator || selfPlayer.hand === null
            ? Array.from({ length: selfPlayer.handCount }).map((_, idx) => (
                <div
                  key={`hidden-hand-${idx}`}
                  data-testid={`spectator-hand-back-${idx}`}
                  className="hand-item"
                >
                  <CardBackSvg backId={cardBackId} width={isMobile ? 42 : 68} />
                </div>
              ))
            : selfPlayer.hand.map((item, idx) => {
                const card = catalog[item.print];
                if (!card) return null;
                const isCandyStage2Pick = candyMode !== null && candyStage2HandRefs.has(item.ref);
                const isPlayable = inCandyStage2Step
                  ? isCandyStage2Pick
                  : playableHandRefs.has(item.ref);
                const isSelected =
                  (selected?.kind === "hand" && selected.ref === item.ref) ||
                  (candyMode !== null &&
                    (candyMode.candyRef === item.ref || candyMode.stage2Ref === item.ref));
                const isDimmed =
                  inCandyStage2Step && !isCandyStage2Pick && item.ref !== candyMode.candyRef;

                return (
                  <div
                    key={item.ref}
                    data-testid={`hand-card-slot-${idx}`}
                    data-hand-ref={item.ref}
                    data-selected={isSelected ? "true" : "false"}
                    data-dragging={dragRef === item.ref}
                    className={`hand-item ${isSelected || (inCandyStage2Step && isCandyStage2Pick) ? "raised" : ""}`.trim()}
                    style={{
                      marginLeft: idx ? handStep - handW : 0,
                      zIndex: isSelected ? layers.selectedHandCard : idx + 1,
                    }}
                  >
                    <CardFace
                      card={card}
                      width={handW}
                      density={isMobile ? "micro" : "compact"}
                      playable={isPlayable && !inCandyStage2Step}
                      validTarget={inCandyStage2Step && isCandyStage2Pick}
                      selected={isSelected}
                      dimmed={isDimmed}
                      onClick={() => onSelectHandCard(item.ref, item.print)}
                    />
                  </div>
                );
              })}
        </div>
      </div>
      {!isTouchInput && scrollEdges.right && (
        <button
          type="button"
          className="hand-scroll-btn right"
          data-testid="hand-scroll-right-btn"
          aria-label="向右滚动手牌"
          onClick={() => scrollHandBy(1)}
        >
          <UiIcon name="chevron-right" size={16} />
        </button>
      )}
    </div>
  );
}
