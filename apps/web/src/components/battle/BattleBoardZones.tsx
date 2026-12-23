import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Action, SeatId } from "@open-poke-dojo/engine";
import {
  CardBackSvg,
  CardFace,
  TrainerAvatar,
  UiIcon,
  type AvatarAttribute,
  type CardPresentation,
} from "@open-poke-dojo/ui";
import type { BattleTimerDisplay } from "../../hooks/useBattleTimers";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";
import { BattleFieldCard, type DamageFloatBadge } from "./BattleFieldCard";
import { BattleLogSection } from "./BattleInspectorPanel";
import { BattleTimerPill, PlayerLockBadge, resolvePlayerAvatarAttribute } from "./BattleTurnHud";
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
          <span>牌库 {player.deck}</span>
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
          <span>弃牌 {player.discard.length}</span>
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
  faceUpPrizes,
  catalog,
  backId,
}: {
  prizes: readonly boolean[];
  faceUpPrizes?: readonly (number | null)[] | undefined;
  catalog: BattleCatalog;
  prizeW: number;
  backId: string;
}) {
  return (
    <div className="table-prizes" data-count={prizes.filter(Boolean).length}>
      {prizes.map((has, idx) => (
        <div className="prize-slot" key={idx} style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}>
          {has &&
            (faceUpPrizes?.[idx] && catalog[faceUpPrizes[idx]!] ? (
              <CardFace card={catalog[faceUpPrizes[idx]!]!} width={prizeW} density="micro" />
            ) : (
              <TableBack backId={backId} width={prizeW} />
            ))}
        </div>
      ))}
    </div>
  );
}

export function BattleCenterSeam({
  isMobile,
  isSpectator,
  mobileGuideBanner,
  dividerColor,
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
  dividerColor?: string | undefined;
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
      style={dividerColor ? ({ "--playmat-divider": dividerColor } as CSSProperties) : undefined}
    >
      {mobileGuideBanner ? (
        <>
          {isMobile && stadiumCard && (
            <button
              type="button"
              className={`mobile-guide-stadium-chip ${useStadium ? "can-abi" : ""}`.trim()}
              data-testid="mobile-guide-stadium-chip"
              aria-label={`查看竞技场 · ${stadiumCard.name}`}
              title={
                toolsSuppressed
                  ? `${stadiumCard.name}（道具失效）`
                  : `查看竞技场 · ${stadiumCard.name}`
              }
              onClick={() => onSelectStadium(stadiumCard)}
            >
              <UiIcon
                name={toolsSuppressed ? "lock" : useStadium ? "sparkles" : "layers"}
                size={12}
              />
              <span>{stadiumCard.name}</span>
            </button>
          )}
          {mobileGuideBanner}
        </>
      ) : (
        <>
          {stadiumCard ? (
            <div className="table-stadium">
              <button
                type="button"
                className={`table-stadium-card ${useStadium ? "can-abi" : ""}`.trim()}
                aria-label={`查看竞技场 · ${stadiumCard.name}`}
                title={stadiumCard.name}
                onClick={() => onSelectStadium(stadiumCard)}
              >
                {isMobile ? (
                  <>
                    {useStadium && <UiIcon name="sparkles" size={11} />}
                    <span className="table-stadium-name">{stadiumCard.name}</span>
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
                <span
                  className="table-tool-lock"
                  data-testid="tools-suppressed"
                  title="双方场上宝可梦道具效果失效"
                  aria-label="道具失效"
                >
                  <UiIcon name="lock" size={10} />
                  {!isMobile && "道具失效"}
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
          ) : (
            isMobile && !isSpectator && <div className="mobile-mid-spacer" aria-hidden="true" />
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const syncScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 4;
    const right = maxScroll > 4 && el.scrollLeft < maxScroll - 4;
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    syncScrollEdges();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", syncScrollEdges, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncScrollEdges) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    window.addEventListener("resize", syncScrollEdges);
    return () => {
      el.removeEventListener("scroll", syncScrollEdges);
      ro?.disconnect();
      window.removeEventListener("resize", syncScrollEdges);
    };
  }, [syncScrollEdges, selfPlayer.handCount, handW, handStep]);

  const scrollHandBy = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(180, handW * 2), behavior: "smooth" });
  };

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
            el.matches(
              '.discard-stack, .lost-zone, [data-testid="mobile-battle-drawer-btn"], [data-testid="collapsed-detail-btn"], [data-testid="collapsed-log-btn"]',
            ),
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
  isTouchInput = isMobile,
  toolsSuppressed,
  getSlotProps,
  damageFloats,
  onClickSlot,
  onZoomCard,
  onInspectEntity,
  onHoverSlot,
}: {
  owner: "self" | "opp";
  bench: BattlePlayerView["bench"];
  catalog: BattleCatalog;
  benchSize: (count: number) => number;
  isMobile: boolean;
  isTouchInput?: boolean;
  toolsSuppressed: boolean;
  getSlotProps: (slot: number) => Record<string, unknown>;
  damageFloats: Record<string, DamageFloatBadge>;
  onClickSlot: (slot: number, printId: number) => void;
  onZoomCard: (card: CardPresentation) => void;
  onInspectEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined;
  onHoverSlot?: ((slot: number, hovering: boolean) => void) | undefined;
}) {
  return (
    <div className="table-bench" data-dense-bench={bench.length > 5 ? "true" : "false"}>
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
            isTouchInput={isTouchInput}
            toolsSuppressed={toolsSuppressed}
            {...getSlotProps(slot)}
            damageFloat={damageFloats[`${owner}:${slot}`] ?? null}
            onClick={() => onClickSlot(slot, live.print)}
            onZoomCard={onZoomCard}
            onInspectEntity={onInspectEntity}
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
  onCollapseSidebar,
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
  onCollapseSidebar?: (() => void) | undefined;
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
            className="battle-tool-icon-btn concede"
            data-testid="concede-btn"
            title="投降"
            aria-label="投降"
            onClick={onRequestConcede}
          >
            <UiIcon name="flag" size={15} />
          </button>
        )}
        {onCollapseSidebar && (
          <button
            type="button"
            className="battle-tool-icon-btn"
            data-testid="collapse-sidebar-btn"
            title="收起侧边栏（纯净战斗场）"
            aria-label="收起侧边栏"
            onClick={onCollapseSidebar}
          >
            <UiIcon name="panel-right-close" size={15} />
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

export function BattleCollapsedChrome({
  isSpectator,
  isSoloMirror,
  seat,
  oppSeat,
  selfName,
  oppName,
  selfPlayer,
  oppPlayer,
  currentTurnSeat,
  accountAvatar,
  timers,
  soloBar,
  quotaStrip,
  floatingLogOpen,
  logs,
  logFilter,
  catalog,
  onExpandSidebar,
  canExpandSidebar = true,
  onOpenDetailSheet,
  onToggleFloatingLog,
  onCloseFloatingLog,
  onOpenSettings,
  onLeaveBattle,
  onRequestConcede,
  onChangeLogFilter,
  onZoomCard,
}: {
  isSpectator: boolean;
  isSoloMirror: boolean;
  seat: SeatId;
  oppSeat: SeatId;
  selfName: string;
  oppName: string;
  selfPlayer: BattlePlayerView;
  oppPlayer: BattlePlayerView;
  currentTurnSeat: SeatId | null;
  accountAvatar: AvatarAttribute;
  timers: BattleTimerDisplay | null;
  soloBar: ReactNode;
  quotaStrip: ReactNode;
  floatingLogOpen: boolean;
  logs: readonly BattleLogEntry[];
  logFilter: string;
  catalog: BattleCatalog;
  onExpandSidebar: () => void;
  canExpandSidebar?: boolean;
  onOpenDetailSheet?: (() => void) | undefined;
  onToggleFloatingLog: () => void;
  onCloseFloatingLog: () => void;
  onOpenSettings: () => void;
  onLeaveBattle: () => void;
  onRequestConcede: () => void;
  onChangeLogFilter: (next: string) => void;
  onZoomCard: (card: CardPresentation) => void;
}) {
  const playerChips: {
    side: "opp" | "self";
    rowSeat: SeatId;
    name: string;
    player: BattlePlayerView;
  }[] = [
    { side: "opp", rowSeat: oppSeat, name: oppName, player: oppPlayer },
    { side: "self", rowSeat: seat, name: selfName, player: selfPlayer },
  ];

  return (
    <>
      {/* Top-Left Compact Match HUD (Pure Arena Mode) */}
      <div className="collapsed-match-hud" data-testid="collapsed-match-hud">
        {timers && (
          <BattleTimerPill
            timers={timers}
            seat={seat}
            oppSeat={oppSeat}
            isSpectator={isSpectator}
            compact
          />
        )}
        <div className="collapsed-players">
          {playerChips.map(({ side, rowSeat, name, player }) => {
            const isSelf = side === "self";
            const prizeCount = player.prizes.filter(Boolean).length;
            return (
              <div
                key={side}
                className={`collapsed-player-chip ${currentTurnSeat === rowSeat ? "active" : ""}`.trim()}
              >
                <TrainerAvatar
                  size={22}
                  attribute={resolvePlayerAvatarAttribute({
                    side,
                    rowSeat,
                    accountAvatar,
                    isSoloMirror,
                  })}
                  activeTurn={currentTurnSeat === rowSeat}
                />
                <div className="collapsed-player-meta">
                  <div className="collapsed-player-name-row">
                    <b>{name}</b>
                    <PlayerLockBadge locks={player.locks} side={side} compact />
                  </div>
                  <small data-testid={isSelf ? undefined : "opp-zone-counts"}>
                    手牌 {player.handCount} · 奖赏 {prizeCount}
                    {player.gxUsed ? " · GX 已使用" : ""}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
        {soloBar && <div className="collapsed-solo-wrap">{soloBar}</div>}
      </div>

      {/* Top-Right Floating Quick Dock (Pure Arena Mode) */}
      <div className="collapsed-battle-dock" data-testid="collapsed-battle-dock">
        {canExpandSidebar ? (
          <button
            type="button"
            className="collapsed-dock-btn"
            data-testid="expand-sidebar-btn"
            title="展开侧边栏"
            aria-label="展开侧边栏"
            onClick={onExpandSidebar}
          >
            <UiIcon name="panel-right-open" size={16} />
          </button>
        ) : (
          onOpenDetailSheet && (
            <button
              type="button"
              className="collapsed-dock-btn"
              data-testid="collapsed-detail-btn"
              title={isSpectator ? "牌面详情与日志" : "卡面详情与日志"}
              aria-label={isSpectator ? "牌面详情" : "卡面详情"}
              onClick={onOpenDetailSheet}
            >
              <UiIcon name="eye" size={16} />
            </button>
          )
        )}
        <button
          type="button"
          className={`collapsed-dock-btn ${floatingLogOpen ? "active" : ""}`.trim()}
          data-testid="collapsed-log-btn"
          title="对局日志"
          aria-label="对局日志"
          aria-pressed={floatingLogOpen}
          onClick={onToggleFloatingLog}
        >
          <UiIcon name="log" size={16} />
        </button>
        <button
          type="button"
          className="collapsed-dock-btn"
          data-testid="collapsed-settings-btn"
          title="对战设置"
          aria-label="对战设置"
          onClick={onOpenSettings}
        >
          <UiIcon name="settings" size={16} />
        </button>
        {!isSpectator && (
          <button
            type="button"
            className="collapsed-dock-btn"
            data-testid="battle-leave-btn"
            title="暂离对局"
            aria-label="暂离"
            onClick={onLeaveBattle}
          >
            <UiIcon name="log-out" size={16} />
          </button>
        )}
        {!isSpectator && (
          <button
            type="button"
            className="collapsed-dock-btn danger"
            data-testid="concede-btn"
            title="投降"
            aria-label="投降"
            onClick={onRequestConcede}
          >
            <UiIcon name="flag" size={16} />
          </button>
        )}
      </div>

      {/* Bottom-Left Compact Turn Quota Strip (Pure Arena Mode) */}
      <div className="collapsed-quota-wrap" data-testid="collapsed-quota-strip">
        {quotaStrip}
      </div>

      {/* Non-Blocking Floating Battle Log Window */}
      {floatingLogOpen && (
        <section
          className="floating-log-window"
          data-testid="floating-log-window"
          aria-label="对局日志"
        >
          <header className="floating-log-hd">
            <h3>对局日志</h3>
            <button
              type="button"
              className="floating-log-close"
              data-testid="close-floating-log-btn"
              aria-label="关闭对局日志"
              onClick={onCloseFloatingLog}
            >
              <UiIcon name="close" size={14} />
            </button>
          </header>
          <div className="floating-log-body table-log">
            <BattleLogSection
              logs={logs}
              filter={logFilter}
              catalog={catalog}
              onChangeFilter={onChangeLogFilter}
              onZoomCard={onZoomCard}
            />
          </div>
        </section>
      )}
    </>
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
