import { useEffect, useRef, useState } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import { getPlaymatTheme, UiIcon } from "@open-poke-dojo/ui";
import { MobileStatus } from "../components/Brand";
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
  PlayerLockBadge,
  PlayerStatusList,
  SoloMirrorBar,
  TurnQuotaStrip,
} from "../components/battle/BattleTurnHud";
import { asLiveEntity, describePeekSummary } from "../components/battle/battleTypes";
import { useBattleEventFx } from "../hooks/useBattleEventFx";
import { DragPreview } from "../hooks/useBattleGesture";
import { useBattleInteraction } from "../hooks/useBattleInteraction";
import { formatClock, useBattleTimers } from "../hooks/useBattleTimers";
import { useIsMobile } from "../hooks/useViewport";
import { useBattleSession } from "../services/battleSession";
import "./battle.css";

export function BattleScreen() {
  const isMobile = useIsMobile();
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const resize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  const {
    account,
    activeMatch,
    commandPending,
    matchError,
    pausedReason,
    soloAutoSwitch = true,
    setSoloAutoSwitch,
    setRoute,
    setActiveSeat,
    dispatchBattleDecision,
    concedeMatch,
    exitSpectate,
    setZoomCard,
    catalog,
    dispatchBattleAction,
    updateSettings,
    zoomCard,
  } = useBattleSession();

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

  const ui = useBattleInteraction({
    env,
    seat,
    isMobile,
    isSpectator,
    isPaused,
    commandPending,
    dragSensitivity: account.settings.dragSensitivity,
    catalog,
    zoomCard,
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
  const selfName = seat === "A" ? activeMatch.seatAName : activeMatch.seatBName;
  const oppName = oppSeat === "A" ? activeMatch.seatAName : activeMatch.seatBName;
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

  // Board scale & sizing (preserves 960x800 Web and 390x844 Mobile reference layout)
  const sidebarWidth = Math.min(320, viewport.w * 0.3);
  const scale = isMobile
    ? Math.min(viewport.w / 390, viewport.h / 844)
    : Math.min((viewport.w - sidebarWidth) / 960, viewport.h / 800);
  const activeW = isMobile ? 92 : 110;
  const oppActiveW = isMobile ? 86 : 110;
  const benchSize = (count: number) => (count > 5 ? (isMobile ? 38 : 72) : isMobile ? 56 : 88);
  const handW = isMobile ? 64 : 108;
  const pileW = isMobile ? 38 : 72;
  const prizeW = isMobile ? 17 : 44;
  const handStep = Math.max(
    Math.ceil(handW * 0.6),
    Math.min(handW + 4, ((isMobile ? 332 : 640) - handW) / Math.max(1, selfPlayer.handCount - 1)),
  );
  const opponentBack = "crimson-dojo";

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
      isMobile={isMobile}
    />
  );

  const controls = (
    <div
      className="match-controls"
      data-mirror={!isSpectator && activeMatch.mode === "solo_mirror"}
    >
      <button type="button" aria-label="对战设置" onClick={() => ui.setSystem("settings")}>
        <UiIcon name="settings" size={14} />
      </button>
      {timers && (
        <b data-testid="battle-timers">
          {formatClock(timers[seat])} / {formatClock(timers[oppSeat])}
        </b>
      )}
      {!isSpectator && (
        <button type="button" data-testid="battle-leave-btn" onClick={() => setRoute("home")}>
          暂离
        </button>
      )}
    </div>
  );

  const soloBar =
    !isSpectator && activeMatch.mode === "solo_mirror" ? (
      <SoloMirrorBar
        seat={seat}
        seatAName={activeMatch.seatAName}
        seatBName={activeMatch.seatBName}
        otherSeatPending={activeMatch.otherSeatPending}
        commandPending={commandPending}
        autoSwitch={soloAutoSwitch}
        isMobile={isMobile}
        onSelectSeat={setActiveSeat}
        onToggleAutoSwitch={(v) => setSoloAutoSwitch?.(v)}
      />
    ) : null;

  const playersEl = (
    <PlayerStatusList
      isMobile={isMobile}
      seat={seat}
      oppSeat={oppSeat}
      selfName={selfName}
      oppName={oppName}
      selfPlayer={selfPlayer}
      oppPlayer={oppPlayer}
      currentTurnSeat={view.current}
      accountAvatar={account.avatar}
    />
  );

  const selectedHand = ui.selected?.kind === "hand" ? ui.selected : null;
  const inspectorEl = (
    <BattleInspectorPanel
      isMobile={isMobile}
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
    isMobile,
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

  const mobileGuideBanner = isMobile ? renderBoardGuideBanner(guideBannerCommonProps) : null;
  const isTransferTargetStep = ui.activeBoardPrompt?.reason === "counter_target";

  return (
    <div
      className={isMobile ? "match mobile-match" : "match web-match"}
      data-testid="battle-screen"
      onPointerOver={(e) => {
        if (isMobile || !account.settings.hoverPreview || ui.drag || ui.selected) return;
        const face = (e.target as Element).closest<HTMLElement>(".mat [data-card-print-id]");
        ui.setHoverPrint(face ? Number(face.dataset.cardPrintId) : null);
      }}
      onPointerLeave={() => ui.setHoverPrint(null)}
      onPointerDownCapture={(e) => {
        ui.setHoverPrint(null);
        ui.gesture.start(e);
      }}
      onPointerUpCapture={ui.handlePointerUpDrop}
      onContextMenu={(e) => {
        const el = (e.target as Element).closest<HTMLElement>("[data-card-print-id]");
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
        style={{ zoom: scale }}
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
          {isMobile ? (
            <>
              <MobileStatus />
              <header className="mobile-players">
                {playersEl}
                {controls}
              </header>
              {soloBar}
            </>
          ) : (
            <div className="opponent-hand">
              {Array.from({ length: Math.min(oppPlayer.handCount, 12) }, (_, i) => (
                <TableBack key={i} backId={opponentBack} width={74} />
              ))}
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
            benchSize={benchSize}
            isMobile={isMobile}
            toolsSuppressed={toolsSuppressed}
            getSlotProps={ui.getOppSlotProps}
            damageFloats={fx.damageFloats}
            onClickSlot={ui.handleOppFieldClick}
            onZoomCard={setZoomCard}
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
                isMobile={isMobile}
                toolsSuppressed={toolsSuppressed}
                {...ui.getOppSlotProps(0)}
                lungeClass={ui.attackAnim === "self" ? "opd-hit-shake" : ""}
                damageFloat={fx.damageFloats["opp:0"] ?? null}
                onClick={() => ui.handleOppFieldClick(0, oppActiveEntity.print)}
                onZoomCard={setZoomCard}
                onHoverChange={
                  isTransferTargetStep
                    ? (hovering) => ui.setTransferHoverSlot(hovering ? 0 : null)
                    : undefined
                }
              />
            )}
          </div>

          <BattlePrizeTrack prizes={oppPlayer.prizes} prizeW={prizeW} backId={opponentBack} />
        </div>

        <BattleCenterSeam
          isMobile={isMobile}
          isSpectator={isSpectator}
          mobileGuideBanner={mobileGuideBanner}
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

          {!ui.controlsLocked &&
            !ui.activeBoardPrompt &&
            ui.directHandAction &&
            ui.activeHandRef && (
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
                isMobile={isMobile}
                toolsSuppressed={toolsSuppressed}
                {...ui.getSelfSlotProps(0)}
                lungeClass={ui.attackAnim === "self" ? "opd-lunge-up" : ""}
                damageFloat={fx.damageFloats["self:0"] ?? null}
                onClick={() => ui.handleSelfFieldClick(0, selfActiveEntity.print)}
                onZoomCard={setZoomCard}
              />
            )}
          </div>

          <BattleBenchRow
            owner="self"
            bench={selfPlayer.bench}
            catalog={catalog}
            benchSize={benchSize}
            isMobile={isMobile}
            toolsSuppressed={toolsSuppressed}
            getSlotProps={ui.getSelfSlotProps}
            damageFloats={fx.damageFloats}
            onClickSlot={ui.handleSelfFieldClick}
            onZoomCard={setZoomCard}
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

          {isMobile && (
            <div className="hand-bar">
              {quotaStrip}
              <b>手牌 {selfPlayer.handCount}</b>
              <button
                type="button"
                data-testid="mobile-battle-drawer-btn"
                onClick={() => {
                  ui.setSidebarTab("log");
                  ui.setMobileSheetOpen(true);
                }}
              >
                <UiIcon name="log" size={14} />
                {isSpectator ? "牌面与日志" : "详情与日志"}
              </button>
            </div>
          )}

          <BattleHandTray
            isMobile={isMobile}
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
          {isMobile && <div className="m-home" />}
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
        />
      </div>

      {!isMobile && (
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
          onZoomCard={setZoomCard}
        />
      )}

      <BattleAuxModals
        isMobile={isMobile}
        isSpectator={isSpectator}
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
          isMobile={isMobile}
          sidebarWidth={sidebarWidth}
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
            isMobile={isMobile}
            animationSpeed={account.settings.animationSpeed}
            boardDirectHandled
            onTogglePeek={() => ui.setPeek(true)}
            onPeekSummaryChange={ui.setPeekSummary}
            onSubmitDecision={ui.submitDecision}
          />
        </div>
      )}
    </div>
  );
}
