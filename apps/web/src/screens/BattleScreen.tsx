import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import { CoinSvg, getPlaymatTheme, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { BattlePromptModals } from "../components/BattlePromptModals";
import { BattleAuxModals } from "../components/battle/BattleAuxModals";
import {
  BattleBoardOverlays,
  renderBoardGuideBanner,
} from "../components/battle/BattleBoardOverlays";
import {
  BattleBenchRow,
  BattleBoardBanners,
  BattleCenterSeam,
  BattleCollapsedChrome,
  BattleHandTray,
  BattlePeekOverlay,
  BattlePiles,
  BattlePrizeTrack,
  BattleRightSidebar,
  TableBack,
} from "../components/battle/BattleBoardZones";
import { BattleFieldCard } from "../components/battle/BattleFieldCard";
import { BattleInspectorPanel } from "../components/battle/BattleInspectorPanel";
import {
  BattleTimerPill,
  PlayerLockBadge,
  PlayerStatusList,
  resolvePlayerAvatarAttribute,
  SoloMirrorBar,
  TurnQuotaStrip,
} from "../components/battle/BattleTurnHud";
import {
  asLiveEntity,
  buildEntityZoomCollection,
  describePeekSummary,
  getEntityAtSlot,
} from "../components/battle/battleTypes";
import { useBattleEventFx } from "../hooks/useBattleEventFx";
import { DragPreview } from "../hooks/useBattleGesture";
import { useBattleInteraction } from "../hooks/useBattleInteraction";
import { useBattleTimers } from "../hooks/useBattleTimers";
import { useBattleViewportMode } from "../hooks/useViewport";
import { useBattleSession } from "../services/battleSession";
import { formatMatchSeatLabel } from "../services/dojoStore";
import "./battle.css";

export function BattleScreen() {
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const resize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const { isTouchInput, isPortraitBoard, forcePureArena } = useBattleViewportMode(viewport);
  const useSheetInspector = isPortraitBoard || forcePureArena;

  const {
    account,
    activeMatch,
    commandPending,
    matchError,
    pausedReason,
    soloAutoSwitch = true,
    setSoloAutoSwitch,
    battleAskAttack,
    setBattleAskAttack,
    battleAimLine,
    setBattleAimLine,
    battleSidebarCollapsed = false,
    setBattleSidebarCollapsed,
    setRoute,
    setActiveSeat,
    dispatchBattleDecision,
    concedeMatch,
    exitSpectate,
    setZoomCard,
    zoomCollection = null,
    setZoomCollection,
    catalog,
    dispatchBattleAction,
    updateSettings,
    zoomCard,
  } = useBattleSession();

  const [localSidebarCollapsed, setLocalSidebarCollapsed] = useState(false);
  const sidebarCollapsed =
    !isPortraitBoard &&
    (forcePureArena ||
      (setBattleSidebarCollapsed ? Boolean(battleSidebarCollapsed) : localSidebarCollapsed));
  const setSidebarCollapsed = useCallback(
    (next: boolean) => {
      if (setBattleSidebarCollapsed) {
        setBattleSidebarCollapsed(next);
      } else {
        setLocalSidebarCollapsed(next);
      }
    },
    [setBattleSidebarCollapsed],
  );

  const boardRef = useRef<HTMLDivElement | null>(null);
  const env = activeMatch ? activeMatch.envelope : null;
  const isSpectator = Boolean(
    activeMatch?.isSpectator ||
    env?.observerRole.role === "spectator" ||
    env?.observerRole.role === "public_replay",
  );
  const isPaused = Boolean(pausedReason);
  const timers = useBattleTimers(env, Boolean(activeMatch?.ended), isPaused);
  const seat: SeatId =
    env?.observerRole.role === "player"
      ? env.observerRole.seat
      : activeMatch
        ? activeMatch.activeSeat
        : "A";
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

  const handleInspectFieldEntity = useCallback(
    (owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => {
      if (!env) return;
      const targetSeat: SeatId = owner === "self" ? seat : seat === "A" ? "B" : "A";
      const entity = getEntityAtSlot(env.view.players[targetSeat], slot);
      if (entity) {
        const collection = buildEntityZoomCollection({
          entity,
          owner,
          slot,
          catalog,
          toolsSuppressed: Boolean(env.view.stadium?.toolsSuppressed),
          focusPrintId,
          focusGroup: isToolPeek ? "tool" : undefined,
        });
        if (collection) {
          if (setZoomCollection) {
            setZoomCollection(collection);
          } else {
            const initialCard =
              collection.items[collection.initialIndex ?? 0]?.card ?? collection.items[0]?.card;
            if (initialCard) setZoomCard(initialCard);
          }
          return;
        }
      }
      if (focusPrintId !== undefined && catalog[focusPrintId]) {
        setZoomCard(catalog[focusPrintId]!);
      }
    },
    [env, seat, catalog, setZoomCollection, setZoomCard],
  );

  const ui = useBattleInteraction({
    env,
    seat,
    isPortraitBoard,
    isTouchInput,
    useSheetInspector,
    isSpectator,
    isPaused,
    commandPending,
    dragSensitivity: account.settings.dragSensitivity,
    catalog,
    zoomCard,
    zoomCollection,
    askAttack: battleAskAttack,
    onChangeAskAttack: setBattleAskAttack,
    aim: battleAimLine,
    onChangeAim: setBattleAimLine,
    onInspectFieldEntity: handleInspectFieldEntity,
    dispatchBattleAction,
    dispatchBattleDecision,
  });

  const fx = useBattleEventFx(env, seat, catalog, account.settings.animationSpeed);

  if (!activeMatch || !env) {
    return (
      <div className="battle-empty-state">
        <p>当前没有进行中的实战对局。</p>
        <button type="button" onClick={() => setRoute("play")}>
          前往对战大厅
        </button>
      </div>
    );
  }

  const view = env.view;
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const selfPlayer = view.players[seat];
  const oppPlayer = view.players[oppSeat];
  const seatLabelOpts = {
    mode: activeMatch.mode,
    deckAName: activeMatch.deckAName,
    deckBName: activeMatch.deckBName,
  };
  const selfName = formatMatchSeatLabel(
    seat,
    activeMatch.seatAName,
    activeMatch.seatBName,
    seatLabelOpts,
  );
  const oppName = formatMatchSeatLabel(
    oppSeat,
    activeMatch.seatAName,
    activeMatch.seatBName,
    seatLabelOpts,
  );
  const isMyTurn =
    !ui.controlsLocked &&
    view.current === seat &&
    view.window === "M" &&
    !view.prompt &&
    !view.waiting;
  const passAction = ui.legalActions.find((a) => a.kind === "pass") ?? null;
  const useStadium = ui.legalActions.find((a) => a.kind === "use_stadium");
  const stadiumCard = view.stadium ? catalog[view.stadium.print] : undefined;
  const toolsSuppressed = Boolean(view.stadium?.toolsSuppressed);
  const selfActiveEntity = asLiveEntity(selfPlayer.active);
  const oppActiveEntity = asLiveEntity(oppPlayer.active);
  const oppActiveCard = oppActiveEntity ? catalog[oppActiveEntity.print] : undefined;

  // Board scale & sizing (preserves 960x800 Web/Landscape and 390x844 Portrait Mobile reference layout)
  const sidebarWidth = Math.min(320, viewport.w * 0.3);
  const effectiveSidebarWidth = isPortraitBoard || sidebarCollapsed ? 0 : sidebarWidth;
  const scale = isPortraitBoard
    ? Math.min(viewport.w / 390, viewport.h / 844)
    : Math.min((viewport.w - effectiveSidebarWidth) / 960, viewport.h / 800);
  const safeScale = scale > 0 ? scale : 1;
  const mobileLogicalBoardW = isPortraitBoard ? Math.min(viewport.w / safeScale, 560) : 390;
  const handTrayW = isPortraitBoard ? Math.max(332, mobileLogicalBoardW - 58) : 640;
  const activeW = isPortraitBoard ? 92 : 104;
  const oppActiveW = isPortraitBoard ? 86 : 104;
  const oppBenchSize = (count: number) =>
    count > 5 ? (isPortraitBoard ? 38 : 70) : isPortraitBoard ? 56 : 84;
  const selfBenchSize = (count: number) =>
    count > 5 ? (isPortraitBoard ? 38 : 68) : isPortraitBoard ? 56 : 82;
  const handW = isPortraitBoard ? 64 : 96;
  const pileW = isPortraitBoard ? 38 : 72;
  const prizeW = isPortraitBoard ? 17 : 44;
  const handStep = Math.max(
    Math.ceil(handW * 0.6),
    Math.min(handW + 4, (handTrayW - handW) / Math.max(1, selfPlayer.handCount - 1)),
  );
  const opponentBack = "crimson-dojo";
  const isSoloMirror = !isSpectator && activeMatch.mode === "solo_mirror";

  const turnBadge = (
    <span className="turn-badge" data-testid="battle-turn-badge">
      第 {view.turn} 回合 ·{" "}
      {isSpectator
        ? view.current === "A"
          ? activeMatch.seatAName
          : activeMatch.seatBName
        : view.current === seat
          ? "你的回合"
          : "对手回合"}
    </span>
  );

  const quotaStrip = (
    <TurnQuotaStrip
      selfPlayer={selfPlayer}
      view={view}
      seat={seat}
      isMyTurn={isMyTurn}
      isMobile={isPortraitBoard}
      isTouchInput={isTouchInput}
    />
  );

  const controls = (
    <div className="match-controls" data-mirror={isSoloMirror}>
      {isPortraitBoard ? (
        <>
          {timers && (
            <BattleTimerPill
              timers={timers}
              seat={seat}
              oppSeat={oppSeat}
              isSpectator={isSpectator}
              compact
            />
          )}
          <button
            type="button"
            className="battle-tool-icon-btn"
            title="对战设置"
            aria-label="对战设置"
            onClick={() => ui.setSystem("settings")}
          >
            <UiIcon name="settings" size={14} />
          </button>
          {!isSpectator && (
            <button
              type="button"
              className="battle-tool-icon-btn"
              data-testid="battle-leave-btn"
              title="暂离对局"
              aria-label="暂离"
              onClick={() => setRoute("home")}
            >
              <UiIcon name="log-out" size={14} />
            </button>
          )}
          {!isSpectator && (
            <button
              type="button"
              className="battle-tool-icon-btn concede"
              data-testid="concede-btn"
              title="投降"
              aria-label="投降"
              onClick={() => ui.setSystem("concede")}
            >
              <UiIcon name="flag" size={14} />
            </button>
          )}
        </>
      ) : (
        <>
          <button
            type="button"
            className="battle-tool-icon-btn"
            title="对战设置"
            aria-label="对战设置"
            onClick={() => ui.setSystem("settings")}
          >
            <UiIcon name="settings" size={14} />
          </button>
          {timers && (
            <BattleTimerPill
              timers={timers}
              seat={seat}
              oppSeat={oppSeat}
              isSpectator={isSpectator}
              compact={false}
            />
          )}
          {!isSpectator && (
            <button type="button" data-testid="battle-leave-btn" onClick={() => setRoute("home")}>
              暂离
            </button>
          )}
        </>
      )}
    </div>
  );

  const soloBar = isSoloMirror ? (
    <SoloMirrorBar
      seat={seat}
      seatAName={activeMatch.deckAName || activeMatch.seatAName}
      seatBName={activeMatch.deckBName || activeMatch.seatBName}
      otherSeatPending={activeMatch.otherSeatPending}
      commandPending={commandPending}
      autoSwitch={soloAutoSwitch}
      isMobile={isPortraitBoard}
      compact={sidebarCollapsed}
      onSelectSeat={setActiveSeat}
      onToggleAutoSwitch={(v) => setSoloAutoSwitch?.(v)}
    />
  ) : null;

  const playersEl = (
    <PlayerStatusList
      isMobile={isPortraitBoard}
      seat={seat}
      oppSeat={oppSeat}
      selfName={selfName}
      oppName={oppName}
      selfPlayer={selfPlayer}
      oppPlayer={oppPlayer}
      currentTurnSeat={view.current}
      accountAvatar={account.avatar}
      isSoloMirror={isSoloMirror}
    />
  );

  const selectedHand = ui.selected?.kind === "hand" ? ui.selected : null;
  const inspectorEl = (
    <BattleInspectorPanel
      isMobile={useSheetInspector}
      isSpectator={isSpectator}
      seat={seat}
      view={view}
      selfPlayer={selfPlayer}
      oppPlayer={oppPlayer}
      catalog={catalog}
      legalActions={ui.legalActions}
      isMyTurn={isMyTurn}
      selected={ui.selected}
      hoverPrint={ui.drag ? null : ui.hoverPrint}
      validFieldTargets={ui.validFieldTargets}
      candyEvolveForSelected={Boolean(
        selectedHand && ui.candyEvolveActions.some((a) => a.candy === selectedHand.ref),
      )}
      multiCardTrainerActions={ui.multiCardTrainerActions}
      onFireAction={ui.fireAction}
      onOpenCostTray={(ref) => {
        ui.setCostTrayCardRef(ref);
        ui.setCostTrayDiscards([]);
      }}
      onZoomCard={setZoomCard}
    />
  );

  const guideBannerCommonProps = {
    isMobile: isPortraitBoard,
    isTouchInput,
    useSheetInspector,
    isSpectator,
    oppSeat,
    oppName,
    envelope: env,
    catalog,
    selfPlayer,
    mode: ui.mode,
    selected: ui.selected,
    activePrompt: ui.activeBoardPrompt,
    retreatAnalysis: ui.retreatAnalysis,
    discardPsychicCount: ui.discardPsychicCount,
    validHandTargetCount: ui.validFieldTargets.size,
    allocations: ui.allocations,
    evolveBenchSelected: ui.evolveBenchSelected,
    overflowBenchSelected: ui.overflowBenchSelected,
    otherSeatPending: activeMatch.otherSeatPending,
    commandPending,
    onSetMode: ui.setMode,
    onCancelMode: () => {
      ui.setMode({ kind: "idle" });
      ui.setSelected(null);
    },
    onSubmitDecision: ui.submitDecision,
    onResetAllocations: () => ui.setAllocations((prev) => prev.map(() => 0)),
    onResetOverflowBench: () => ui.setOverflowBenchSelected([]),
    onOpenMobileInspector: () => {
      ui.setSidebarTab("detail");
      ui.setMobileSheetOpen(true);
    },
    onSwitchSeat: setActiveSeat,
  };

  const mobileGuideBanner = isPortraitBoard ? renderBoardGuideBanner(guideBannerCommonProps) : null;
  const isTransferTargetStep = ui.activeBoardPrompt?.reason === "counter_target";

  const playmatTone = playmat.id === "polar-starlight" ? "dark" : "light";
  const isWideMobile = isPortraitBoard && viewport.w / 390 > viewport.h / 844 + 0.01;

  const showFrostedDropZone =
    !ui.controlsLocked &&
    !ui.activeBoardPrompt &&
    !(useSheetInspector && ui.mobileSheetOpen) &&
    Boolean(ui.directHandAction) &&
    Boolean(ui.activeHandRef) &&
    (isPortraitBoard || sidebarCollapsed || Boolean(ui.drag));

  return (
    <div
      className={isPortraitBoard ? "match mobile-match" : "match web-match"}
      data-testid="battle-screen"
      data-touch={isTouchInput ? "true" : "false"}
      data-board-layout={isPortraitBoard ? "portrait" : "landscape"}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      data-spectator={isSpectator ? "true" : "false"}
      data-playmat-tone={playmatTone}
      style={
        {
          "--battle-sidebar-w": `${effectiveSidebarWidth}px`,
          "--playmat-divider": playmat.dividerColor,
          ...(isPortraitBoard ? { background: playmat.playerGradient } : {}),
        } as CSSProperties
      }
      onPointerOver={(e) => {
        if (isTouchInput || !account.settings.hoverPreview || ui.drag || ui.selected) return;
        const face =
          e.target instanceof Element
            ? e.target.closest<HTMLElement>(".mat [data-card-print-id]")
            : null;
        ui.setHoverPrint(face ? Number(face.dataset.cardPrintId) : null);
      }}
      onPointerLeave={() => ui.setHoverPrint(null)}
      onPointerDownCapture={(e) => {
        ui.setHoverPrint(null);
        ui.gesture.start(e);
      }}
      onPointerUpCapture={ui.handlePointerUpDrop}
      onContextMenu={(e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target) return;
        const fieldEl = target.closest<HTMLElement>("[data-board-owner][data-board-slot]");
        if (fieldEl) {
          const rawOwner = fieldEl.dataset.boardOwner;
          const rawSlot = fieldEl.dataset.boardSlot;
          const owner = rawOwner === "self" || rawOwner === "opp" ? rawOwner : null;
          const slot = rawSlot !== undefined && rawSlot !== "" ? Number(rawSlot) : Number.NaN;
          if (owner && Number.isSafeInteger(slot)) {
            e.preventDefault();
            ui.gesture.cancel();
            const cardEl = target.closest<HTMLElement>("[data-card-print-id]");
            const clickedPrintId = cardEl ? Number(cardEl.dataset.cardPrintId) : undefined;
            const isToolPeek = Boolean(target.closest(".tool-peek"));
            handleInspectFieldEntity(
              owner,
              slot,
              clickedPrintId !== undefined && Number.isFinite(clickedPrintId)
                ? clickedPrintId
                : undefined,
              isToolPeek,
            );
            return;
          }
        }
        const el = target.closest<HTMLElement>("[data-card-print-id]");
        if (!el) return;
        e.preventDefault();
        ui.gesture.cancel();
        const card = catalog[Number(el.dataset.cardPrintId)];
        if (card) setZoomCard(card);
      }}
      data-battle-window={view.window}
      data-battle-turn={view.turn}
      data-battle-current={view.current ?? ""}
    >
      {ui.drag && (
        <DragPreview
          aim={ui.aim}
          drag={ui.drag}
          locked={ui.dragLocked}
          needsTarget={ui.dragHasTarget}
        />
      )}

      {/* Left / Main Battle Board (overflow: clip strictly enforced) */}
      <div
        ref={boardRef}
        data-testid="battle-board-root"
        data-wide-mobile={isWideMobile ? "true" : "false"}
        className="mat"
        onClick={(e) => {
          const target = e.target as Element;
          if (
            !target.closest("[data-card-print-id]") &&
            !target.closest(".field-action-popover") &&
            !target.closest(".retreat-energy-strip") &&
            !target.closest(".board-guide-banner")
          ) {
            if (ui.mode.kind === "context" || ui.mode.kind === "hand_multi_action") {
              ui.setMode({ kind: "idle" });
            }
          }
        }}
        style={
          {
            zoom: scale,
            "--battle-scale": String(safeScale),
          } as CSSProperties
        }
      >
        <BattleBoardBanners
          isSpectator={isSpectator}
          roomCode={activeMatch.roomCode}
          pausedReason={pausedReason}
          matchError={matchError}
          onExitSpectate={exitSpectate}
          onRequestConcede={() => ui.setSystem("concede")}
        />

        {/* Opponent Half */}
        <div
          className="table-half opponent"
          style={{
            backgroundImage: `radial-gradient(#ffffff47 1.5px,transparent 1.6px),${playmat.opponentGradient}`,
            color: playmat.textColor,
          }}
        >
          {isPortraitBoard ? (
            <>
              <header className="mobile-players">
                {playersEl}
                {controls}
              </header>
              {soloBar}
              <div className="mobile-opp-hand" aria-label={`对手手牌 ${oppPlayer.handCount} 张`}>
                {oppPlayer.handCount > 0 && (
                  <div className="mobile-opp-hand-cards" aria-hidden="true">
                    {Array.from({ length: Math.min(oppPlayer.handCount, 6) }, (_, i) => (
                      <TableBack key={i} backId={opponentBack} width={18} />
                    ))}
                  </div>
                )}
                <span className="opp-hand-badge" data-testid="opp-hand-count-badge">
                  手牌 {oppPlayer.handCount}
                </span>
              </div>
            </>
          ) : (
            <div className="opponent-hand">
              <div className="opponent-hand-cards" aria-hidden="true">
                {Array.from({ length: Math.min(oppPlayer.handCount, 12) }, (_, i) => (
                  <TableBack key={i} backId={opponentBack} width={70} />
                ))}
              </div>
              <span className="opp-hand-badge" data-testid="opp-hand-count-badge">
                手牌 {oppPlayer.handCount}
              </span>
            </div>
          )}

          <div className="board-half-lock opp">
            <PlayerLockBadge locks={oppPlayer.locks} side="opp" />
          </div>

          <BattlePiles
            opponent
            player={oppPlayer}
            name={oppName}
            pileW={pileW}
            backId={opponentBack}
            catalog={catalog}
            onOpenZoneModal={ui.setZoneModal}
          />

          <BattleBenchRow
            owner="opp"
            bench={oppPlayer.bench}
            catalog={catalog}
            benchSize={oppBenchSize}
            isMobile={isPortraitBoard}
            isTouchInput={isTouchInput}
            toolsSuppressed={toolsSuppressed}
            getSlotProps={ui.getOppSlotProps}
            damageFloats={fx.damageFloats}
            onClickSlot={ui.handleOppFieldClick}
            onZoomCard={setZoomCard}
            onInspectEntity={handleInspectFieldEntity}
            onHoverSlot={
              isTransferTargetStep
                ? (slot, hovering) => ui.setTransferHoverSlot(hovering ? slot : null)
                : undefined
            }
          />

          <div className="table-active">
            {oppActiveEntity && oppActiveCard && (
              <BattleFieldCard
                owner="opp"
                slot={0}
                entity={oppActiveEntity}
                card={oppActiveCard}
                catalog={catalog}
                width={oppActiveW}
                isMobile={isPortraitBoard}
                isTouchInput={isTouchInput}
                toolsSuppressed={toolsSuppressed}
                {...ui.getOppSlotProps(0)}
                lungeClass={ui.attackAnim === "self" ? "opd-hit-shake" : ""}
                damageFloat={fx.damageFloats["opp:0"] ?? null}
                onClick={() => ui.handleOppFieldClick(0, oppActiveEntity.print)}
                onZoomCard={setZoomCard}
                onInspectEntity={handleInspectFieldEntity}
                onHoverChange={
                  isTransferTargetStep
                    ? (hovering) => ui.setTransferHoverSlot(hovering ? 0 : null)
                    : undefined
                }
              />
            )}
          </div>

          <BattlePrizeTrack
            catalog={catalog}
            faceUpPrizes={oppPlayer.faceUpPrizes}
            prizes={oppPlayer.prizes}
            prizeW={prizeW}
            backId={opponentBack}
          />
        </div>

        <BattleCenterSeam
          isMobile={isPortraitBoard}
          isSpectator={isSpectator}
          mobileGuideBanner={mobileGuideBanner}
          dividerColor={playmat.dividerColor}
          stadiumCard={stadiumCard}
          toolsSuppressed={toolsSuppressed}
          useStadium={useStadium}
          turnBadge={turnBadge}
          passAction={passAction}
          onSelectStadium={(card) => {
            ui.setSelected({ kind: "stadium", printId: card.printId });
            setZoomCard(card);
          }}
          onFireAction={ui.fireAction}
        />

        {/* Own Half */}
        <div
          className="table-half own"
          style={{
            backgroundImage: `radial-gradient(#ffffff4d 1.5px,transparent 1.6px),${playmat.playerGradient}`,
            color: playmat.textColor,
          }}
        >
          <div className="board-half-lock self">
            <PlayerLockBadge locks={selfPlayer.locks} side="self" />
          </div>

          {showFrostedDropZone && ui.directHandAction && (
            <button
              type="button"
              data-testid="frosted-drop-zone"
              className="frosted-drop-zone"
              onClick={() => ui.fireAction(ui.directHandAction!)}
            >
              点击释放打出
            </button>
          )}

          <BattlePrizeTrack
            catalog={catalog}
            faceUpPrizes={selfPlayer.faceUpPrizes}
            prizes={selfPlayer.prizes}
            prizeW={prizeW}
            backId={account.cosmetics.cardBackId}
          />

          <div className="table-active">
            {selfActiveEntity && catalog[selfActiveEntity.print] && (
              <BattleFieldCard
                owner="self"
                slot={0}
                entity={selfActiveEntity}
                card={catalog[selfActiveEntity.print]!}
                catalog={catalog}
                width={activeW}
                isMobile={isPortraitBoard}
                isTouchInput={isTouchInput}
                toolsSuppressed={toolsSuppressed}
                {...ui.getSelfSlotProps(0)}
                lungeClass={ui.attackAnim === "self" ? "opd-lunge-up" : ""}
                damageFloat={fx.damageFloats["self:0"] ?? null}
                onClick={() => ui.handleSelfFieldClick(0, selfActiveEntity.print)}
                onZoomCard={setZoomCard}
                onInspectEntity={handleInspectFieldEntity}
              />
            )}
          </div>

          <BattleBenchRow
            owner="self"
            bench={selfPlayer.bench}
            catalog={catalog}
            benchSize={selfBenchSize}
            isMobile={isPortraitBoard}
            isTouchInput={isTouchInput}
            toolsSuppressed={toolsSuppressed}
            getSlotProps={ui.getSelfSlotProps}
            damageFloats={fx.damageFloats}
            onClickSlot={ui.handleSelfFieldClick}
            onZoomCard={setZoomCard}
            onInspectEntity={handleInspectFieldEntity}
          />

          <BattlePiles
            opponent={false}
            player={selfPlayer}
            name={selfName}
            pileW={pileW}
            backId={account.cosmetics.cardBackId}
            catalog={catalog}
            onOpenZoneModal={ui.setZoneModal}
          />

          {isPortraitBoard && (
            <div className="hand-bar">
              <div
                className={`mobile-self-status ${view.current === seat ? "active-turn" : ""}`.trim()}
                data-testid="mobile-self-status"
                title={selfName}
              >
                <TrainerAvatar
                  size={24}
                  attribute={resolvePlayerAvatarAttribute({
                    side: "self",
                    rowSeat: seat,
                    accountAvatar: account.avatar,
                    isSoloMirror,
                  })}
                  activeTurn={view.current === seat}
                />
                <b>手牌 {selfPlayer.handCount}</b>
                <PlayerLockBadge locks={selfPlayer.locks} side="self" compact />
              </div>
              {quotaStrip}
              <button
                type="button"
                className="mobile-drawer-trigger"
                data-testid="mobile-battle-drawer-btn"
                onClick={() => {
                  ui.setSidebarTab("log");
                  ui.setMobileSheetOpen(true);
                }}
              >
                <UiIcon name="log" size={13} />
                <span>{isSpectator ? "牌面·日志" : "详情·日志"}</span>
              </button>
            </div>
          )}

          <BattleHandTray
            isMobile={isPortraitBoard}
            isTouchInput={isTouchInput}
            isSpectator={isSpectator}
            selfPlayer={selfPlayer}
            catalog={catalog}
            cardBackId={account.cosmetics.cardBackId}
            handW={handW}
            handStep={handStep}
            mode={ui.mode}
            selected={ui.selected}
            dragRef={ui.drag?.ref ?? null}
            playableHandRefs={ui.playableHandRefs}
            candyStage2HandRefs={ui.candyStage2HandRefs}
            onSelectHandCard={ui.handleSelectHandCard}
          />
        </div>

        <BattleBoardOverlays
          {...guideBannerCommonProps}
          boardRef={boardRef}
          seat={seat}
          oppPlayer={oppPlayer}
          legalActions={ui.legalActions}
          isMyTurn={isMyTurn}
          retreatActions={ui.retreatActions}
          embraceActions={ui.embraceActions}
          transferSourceSlot={ui.transferSourceSlot}
          transferTargetSlot={ui.transferTargetSlot}
          transferHoverSlot={ui.transferHoverSlot}
          spotlight={fx.spotlight}
          askAttack={ui.askAttack}
          scale={scale}
          onFireAction={ui.fireAction}
          onRequestConfirmAttack={ui.setConfirmAttack}
          onToggleRetreatDiscard={ui.handleToggleRetreatDiscard}
          onStartRetreat={ui.handleStartRetreat}
          onZoomCard={setZoomCard}
          onInspectFieldEntity={handleInspectFieldEntity}
        />
      </div>

      {!isPortraitBoard && !sidebarCollapsed && (
        <BattleRightSidebar
          sidebarWidth={sidebarWidth}
          isSpectator={isSpectator}
          controls={controls}
          soloBar={soloBar}
          playersEl={playersEl}
          quotaStrip={quotaStrip}
          inspectorEl={inspectorEl}
          logs={activeMatch.logs}
          logFilter={ui.logFilter}
          catalog={catalog}
          onChangeLogFilter={ui.setLogFilter}
          onRequestConcede={() => ui.setSystem("concede")}
          onCollapseSidebar={() => setSidebarCollapsed(true)}
          onZoomCard={setZoomCard}
        />
      )}

      {!isPortraitBoard && sidebarCollapsed && (
        <BattleCollapsedChrome
          isSpectator={isSpectator}
          isSoloMirror={isSoloMirror}
          seat={seat}
          oppSeat={oppSeat}
          selfName={selfName}
          oppName={oppName}
          selfPlayer={selfPlayer}
          oppPlayer={oppPlayer}
          currentTurnSeat={view.current}
          accountAvatar={account.avatar}
          timers={timers}
          soloBar={soloBar}
          quotaStrip={quotaStrip}
          floatingLogOpen={ui.floatingLogOpen}
          logs={activeMatch.logs}
          logFilter={ui.logFilter}
          catalog={catalog}
          canExpandSidebar={!forcePureArena}
          onOpenDetailSheet={() => {
            ui.setFloatingLogOpen(false);
            ui.setSidebarTab("detail");
            ui.setMobileSheetOpen(true);
          }}
          onExpandSidebar={() => {
            ui.setFloatingLogOpen(false);
            setSidebarCollapsed(false);
          }}
          onToggleFloatingLog={() => ui.setFloatingLogOpen((prev) => !prev)}
          onCloseFloatingLog={() => ui.setFloatingLogOpen(false)}
          onOpenSettings={() => ui.setSystem("settings")}
          onLeaveBattle={() => setRoute("home")}
          onRequestConcede={() => ui.setSystem("concede")}
          onChangeLogFilter={ui.setLogFilter}
          onZoomCard={setZoomCard}
        />
      )}

      <BattleAuxModals
        isMobile={isPortraitBoard}
        isTouchInput={isTouchInput}
        sheetEnabled={useSheetInspector}
        isSpectator={isSpectator}
        sidebarWidth={effectiveSidebarWidth}
        catalog={catalog}
        selfPlayer={selfPlayer}
        logs={activeMatch.logs}
        logFilter={ui.logFilter}
        onChangeLogFilter={ui.setLogFilter}
        sidebarTab={ui.sidebarTab}
        onChangeSidebarTab={ui.setSidebarTab}
        mobileSheetOpen={ui.mobileSheetOpen}
        onCloseMobileSheet={() => ui.setMobileSheetOpen(false)}
        inspectorEl={inspectorEl}
        costTrayCardRef={ui.costTrayCardRef}
        costTrayDiscards={ui.costTrayDiscards}
        requiredCostDiscards={ui.requiredCostDiscards}
        matchingCostAction={ui.matchingCostAction}
        onToggleCostDiscard={(ref) =>
          ui.setCostTrayDiscards((prev) =>
            prev.includes(ref)
              ? prev.filter((x) => x !== ref)
              : prev.length < ui.requiredCostDiscards
                ? [...prev, ref]
                : prev,
          )
        }
        onCancelCostTray={() => {
          ui.setCostTrayCardRef(null);
          ui.setCostTrayDiscards([]);
        }}
        onConfirmCostTray={(action) => {
          ui.fireAction(action);
          ui.setCostTrayCardRef(null);
          ui.setCostTrayDiscards([]);
        }}
        zoneModal={ui.zoneModal}
        onCloseZoneModal={() => ui.setZoneModal(null)}
        system={ui.system}
        confirmAttack={ui.confirmAttack}
        legalActions={ui.legalActions}
        animationSpeed={account.settings.animationSpeed}
        askAttack={ui.askAttack}
        aim={ui.aim}
        onSetSystem={ui.setSystem}
        onClearSystemAndAttack={() => {
          ui.setSystem(null);
          ui.setConfirmAttack(null);
        }}
        onToggleFastAnim={(fast) => updateSettings({ animationSpeed: fast ? "fast" : "standard" })}
        onToggleAskAttack={ui.setAskAttack}
        onToggleAim={ui.setAim}
        onConcede={concedeMatch}
        onFireAction={ui.fireAction}
        onZoomCard={setZoomCard}
      />

      {ui.peek && ui.canPeek && (
        <BattlePeekOverlay
          isMobile={isPortraitBoard}
          sidebarWidth={effectiveSidebarWidth}
          peekSummary={ui.peekSummary}
          fallbackSummary={describePeekSummary(ui.rawPrompt, 0, catalog, env)}
          catalog={catalog}
          onZoomCard={setZoomCard}
          onRestore={() => ui.setPeek(false)}
        />
      )}

      {!ui.controlsLocked && (
        <div hidden={ui.peek && ui.canPeek}>
          <BattlePromptModals
            seat={seat}
            envelope={env}
            cardBackId={account.cosmetics.cardBackId}
            isMobile={isPortraitBoard}
            animationSpeed={account.settings.animationSpeed}
            boardDirectHandled
            onTogglePeek={() => ui.setPeek(true)}
            onPeekSummaryChange={ui.setPeekSummary}
            onSubmitDecision={ui.submitDecision}
          />
        </div>
      )}

      {fx.coinFlip &&
        (() => {
          const flips = fx.coinFlip.flips;
          const heads = flips.filter(Boolean).length;
          const tails = flips.length - heads;
          const latestHeads = Boolean(flips[flips.length - 1]);
          const actorLabel = formatMatchSeatLabel(
            fx.coinFlip.seat,
            activeMatch.seatAName,
            activeMatch.seatBName,
            seatLabelOpts,
          );
          const outcomeText =
            flips.length === 1
              ? latestHeads
                ? "硬币正面"
                : "硬币反面"
              : `${heads} 正 ${tails} 反`;
          const outcomeAttr =
            flips.length === 1 ? (latestHeads ? "heads" : "tails") : heads > 0 ? "mixed" : "tails";
          return (
            <div
              key={fx.coinFlip.key}
              className={`coin-flip-toast ${outcomeAttr}`}
              data-testid="coin-flip-toast"
              data-coin-outcome={outcomeAttr}
              role="status"
              aria-live="polite"
            >
              <CoinSvg
                coinId={account.cosmetics.coinId}
                size={isPortraitBoard ? 30 : 36}
                side={latestHeads ? "heads" : "tails"}
                spinning
              />
              <div className="coin-flip-toast-body">
                <div className="coin-flip-toast-meta">
                  <span>{actorLabel}</span>
                  {fx.coinFlip.card && (
                    <>
                      <span aria-hidden="true">·</span>
                      <b>{fx.coinFlip.card.name}</b>
                    </>
                  )}
                </div>
                <div className="coin-flip-toast-result">
                  <strong>{outcomeText}</strong>
                  {flips.length > 1 && (
                    <span className="coin-flip-toast-seq">
                      {flips.map((f) => (f ? "正" : "反")).join(" / ")}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
