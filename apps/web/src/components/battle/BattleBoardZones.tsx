import type { ReactNode } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { CardBackSvg, CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";
import { BattleFieldCard, type DamageFloatBadge } from "./BattleFieldCard";
import { BattleLogSection } from "./BattleInspectorPanel";
import {
  asLiveEntity,
  describeActionKind,
  type BattlePlayerView,
  type BoardInteractionMode,
  type SelectedSubject,
} from "./battleTypes";

export function TableBack({ backId, width }: { backId: string; width: number }) {
  if (backId !== "classic-blue" && backId !== "crimson-dojo")
    return <CardBackSvg backId={backId} width={width} />;
  return (
    <div
      role="img"
      aria-label="卡背"
      className={backId === "crimson-dojo" ? "table-back red" : "table-back"}
      style={{ width, fontSize: width / 10 }}
    />
  );
}

export function BattlePiles({
  opponent,
  player,
  name,
  pileW,
  backId,
  catalog,
  onOpenZoneModal,
}: {
  opponent: boolean;
  player: BattlePlayerView;
  name: string;
  pileW: number;
  backId: string;
  catalog: BattleCatalog;
  onOpenZoneModal: (zone: { title: string; prints: number[] }) => void;
}) {
  const top = player.discard.at(-1);
  const lastCard = top === undefined ? undefined : catalog[top];
  return (
    <>
      <div className="table-piles" data-count={player.deck}>
        <div className="pile-stack">
          <TableBack backId={backId} width={pileW} />
          <span>{player.deck}</span>
        </div>
        <button
          type="button"
          className="pile-stack discard-stack"
          data-count={player.discard.length}
          style={{ width: pileW }}
          aria-label={opponent ? "查看对手弃牌堆" : "查看我方弃牌堆"}
          data-testid={opponent ? "opp-discard-btn" : "self-discard-btn"}
          onClick={() => onOpenZoneModal({ title: name + " 弃牌堆", prints: player.discard })}
        >
          {lastCard && <CardFace card={lastCard} width="100%" density="micro" />}
          <span>弃 {player.discard.length}</span>
        </button>
      </div>
      <button
        type="button"
        className="lost-zone"
        aria-label={name + " 放逐区"}
        onClick={() => onOpenZoneModal({ title: name + " 放逐区", prints: player.lostZone })}
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor">
          <ellipse cx="8" cy="8" rx="5" ry="7" transform="rotate(35 8 8)" />
          <ellipse cx="8" cy="8" rx="5" ry="7" transform="rotate(-35 8 8)" />
        </svg>
        放逐 {player.lostZone.length}
      </button>
    </>
  );
}

export function BattlePrizeTrack({
  prizes,
  prizeW,
  backId,
}: {
  prizes: readonly boolean[];
  prizeW: number;
  backId: string;
}) {
  return (
    <div className="table-prizes" data-count={prizes.filter(Boolean).length}>
      {prizes.map((has, idx) => (
        <div className="prize-slot" key={idx} style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}>
          {has && <TableBack backId={backId} width={prizeW} />}
        </div>
      ))}
    </div>
  );
}

export function BattleCenterSeam({
  isMobile,
  isSpectator,
  mobileGuideBanner,
  stadiumCard,
  toolsSuppressed,
  useStadium,
  turnBadge,
  passAction,
  onSelectStadium,
  onFireAction,
}: {
  isMobile: boolean;
  isSpectator: boolean;
  mobileGuideBanner: ReactNode;
  stadiumCard: CardPresentation | undefined;
  toolsSuppressed: boolean;
  useStadium: Action | undefined;
  turnBadge: ReactNode;
  passAction: Action | null;
  onSelectStadium: (card: CardPresentation) => void;
  onFireAction: (action: Action) => void;
}) {
  return (
    <div
      className={`table-mid ${mobileGuideBanner ? "has-mobile-guide" : ""}`.trim()}
      data-has-spectator={isSpectator ? "true" : "false"}
    >
      {mobileGuideBanner ? (
        mobileGuideBanner
      ) : (
        <>
          {stadiumCard && (
            <div className="table-stadium">
              <button
                type="button"
                className={`table-stadium-card ${useStadium ? "can-abi" : ""}`.trim()}
                aria-label={`查看竞技场 · ${stadiumCard.name}`}
                onClick={() => onSelectStadium(stadiumCard)}
              >
                {isMobile ? (
                  <>
                    {useStadium && <UiIcon name="sparkles" size={11} />}
                    <span>{stadiumCard.name}</span>
                  </>
                ) : (
                  <>
                    <CardFace card={stadiumCard} width={62} density="micro" />
                    {useStadium && (
                      <span className="stadium-abi-dot" data-testid="stadium-ability-dot">
                        <UiIcon name="sparkles" size={11} />
                      </span>
                    )}
                  </>
                )}
              </button>
              {toolsSuppressed && (
                <span className="table-tool-lock" data-testid="tools-suppressed">
                  <UiIcon name="lock" size={10} />
                  道具失效
                </span>
              )}
              {useStadium && (
                <button
                  type="button"
                  className="table-stadium-use"
                  data-testid="use-stadium-btn"
                  aria-label={`发动竞技场 · ${stadiumCard.name}`}
                  onClick={() => onFireAction(useStadium)}
                >
                  发动
                </button>
              )}
            </div>
          )}
          {turnBadge}
        </>
      )}
      {!isSpectator && (
        <button
          type="button"
          className="endbtn"
          data-testid="pass-turn-btn"
          disabled={!passAction}
          onClick={() => passAction && onFireAction(passAction)}
        >
          {describeActionKind("pass")}
        </button>
      )}
    </div>
  );
}

export function BattleHandTray({
  isMobile,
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

  return (
    <div className="table-hand">
      <div data-testid="player-hand" className="hand-scroll">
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
                    data-dragging={dragRef === item.ref}
                    className={`hand-item ${isSelected || (inCandyStage2Step && isCandyStage2Pick) ? "raised" : ""}`.trim()}
                    style={{
                      marginLeft: idx ? handStep - handW : 0,
                      zIndex: isSelected ? 20 : idx + 1,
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
    </div>
  );
}

export function BattlePeekOverlay({
  isMobile,
  sidebarWidth,
  peekSummary,
  fallbackSummary,
  catalog,
  onZoomCard,
  onRestore,
}: {
  isMobile: boolean;
  sidebarWidth: number;
  peekSummary: string;
  fallbackSummary: string;
  catalog: BattleCatalog;
  onZoomCard: (card: CardPresentation) => void;
  onRestore: () => void;
}) {
  return (
    <>
      <div
        className="peek-shield"
        data-testid="peek-shield"
        style={{ right: isMobile ? 0 : sidebarWidth }}
        onClick={(e) => {
          const under = document.elementsFromPoint(e.clientX, e.clientY);
          const passthrough = under.find((el) =>
            el.matches('.discard-stack, .lost-zone, [data-testid="mobile-battle-drawer-btn"]'),
          ) as HTMLElement | undefined;
          if (passthrough) {
            passthrough.click();
            return;
          }
          const cardEl = under.find((el) => el.matches(".mat [data-card-print-id]"));
          const printId = Number(cardEl?.getAttribute("data-card-print-id"));
          const card = catalog[printId];
          if (card) onZoomCard(card);
        }}
      />
      <div
        className="peek-bar"
        data-testid="peek-bar"
        style={isMobile ? undefined : { left: `calc((100% - ${sidebarWidth}px) / 2)` }}
      >
        <UiIcon name="eye" size={14} />
        <b>{peekSummary || fallbackSummary}</b>
        <button
          type="button"
          className="peek-restore-btn"
          data-testid="peek-restore-btn"
          onClick={onRestore}
        >
          返回选择
        </button>
      </div>
    </>
  );
}

export function BattleBenchRow({
  owner,
  bench,
  catalog,
  benchSize,
  isMobile,
  toolsSuppressed,
  getSlotProps,
  damageFloats,
  onClickSlot,
  onZoomCard,
  onHoverSlot,
}: {
  owner: "self" | "opp";
  bench: BattlePlayerView["bench"];
  catalog: BattleCatalog;
  benchSize: (count: number) => number;
  isMobile: boolean;
  toolsSuppressed: boolean;
  getSlotProps: (slot: number) => Record<string, unknown>;
  damageFloats: Record<string, DamageFloatBadge>;
  onClickSlot: (slot: number, printId: number) => void;
  onZoomCard: (card: CardPresentation) => void;
  onHoverSlot?: ((slot: number, hovering: boolean) => void) | undefined;
}) {
  return (
    <div className="table-bench">
      {bench.map((mon, idx) => {
        const live = asLiveEntity(mon);
        const entry = live ? catalog[live.print] : undefined;
        if (!live || !entry) return null;
        const slot = idx + 1;
        return (
          <BattleFieldCard
            key={`${owner === "opp" ? "ob" : "sb"}-${idx}`}
            owner={owner}
            slot={slot}
            entity={live}
            card={entry}
            catalog={catalog}
            width={benchSize(bench.length)}
            isMobile={isMobile}
            toolsSuppressed={toolsSuppressed}
            {...getSlotProps(slot)}
            damageFloat={damageFloats[`${owner}:${slot}`] ?? null}
            onClick={() => onClickSlot(slot, live.print)}
            onZoomCard={onZoomCard}
            onHoverChange={onHoverSlot ? (hovering) => onHoverSlot(slot, hovering) : undefined}
          />
        );
      })}
      {Array.from({ length: Math.max(0, 5 - bench.length) }, (_, i) => (
        <i key={i} style={{ width: benchSize(5) }} />
      ))}
    </div>
  );
}

export function BattleRightSidebar({
  sidebarWidth,
  isSpectator,
  controls,
  soloBar,
  playersEl,
  quotaStrip,
  inspectorEl,
  logs,
  logFilter,
  catalog,
  onChangeLogFilter,
  onRequestConcede,
  onZoomCard,
}: {
  sidebarWidth: number;
  isSpectator: boolean;
  controls: ReactNode;
  soloBar: ReactNode;
  playersEl: ReactNode;
  quotaStrip: ReactNode;
  inspectorEl: ReactNode;
  logs: readonly BattleLogEntry[];
  logFilter: string;
  catalog: BattleCatalog;
  onChangeLogFilter: (next: string) => void;
  onRequestConcede: () => void;
  onZoomCard: (card: CardPresentation) => void;
}) {
  return (
    <aside
      data-testid="battle-right-sidebar"
      className="battle-right-sidebar"
      style={{ width: sidebarWidth }}
    >
      <div className="battle-tools">
        {controls}
        {!isSpectator && (
          <button
            type="button"
            data-testid="concede-btn"
            title="结束并结算"
            aria-label="结束并结算"
            onClick={onRequestConcede}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeWidth="2"
            >
              <path d="M5 22V3h14l-3 5 3 5H5" />
            </svg>
          </button>
        )}
      </div>
      {soloBar}
      {playersEl}
      {quotaStrip}
      <section className="table-inspect">{inspectorEl}</section>
      <section className="table-log">
        <BattleLogSection
          logs={logs}
          filter={logFilter}
          catalog={catalog}
          onChangeFilter={onChangeLogFilter}
          onZoomCard={onZoomCard}
        />
      </section>
    </aside>
  );
}

export function BattleBoardBanners({
  isSpectator,
  roomCode,
  pausedReason,
  matchError,
  onExitSpectate,
  onRequestConcede,
}: {
  isSpectator: boolean;
  roomCode?: string | null | undefined;
  pausedReason: string | null;
  matchError: string | null;
  onExitSpectate: () => void;
  onRequestConcede: () => void;
}) {
  return (
    <>
      {isSpectator && (
        <div data-testid="spectator-banner" className="spectator-banner">
          <span>
            观战模式 · 公开视角
            {roomCode ? ` · 房号 ${roomCode}` : ""}
          </span>
          <button type="button" data-testid="exit-spectate-btn" onClick={onExitSpectate}>
            退出观战
          </button>
        </div>
      )}
      {pausedReason && (
        <div role="status" data-testid="battle-paused-banner" className="board-alert-banner warn">
          {pausedReason}
        </div>
      )}
      {!isSpectator && matchError && (
        <div role="alert" data-testid="battle-error-banner" className="board-alert-banner error">
          <span>{matchError}</span>
          <button type="button" onClick={onRequestConcede}>
            结束结算
          </button>
        </div>
      )}
    </>
  );
}
