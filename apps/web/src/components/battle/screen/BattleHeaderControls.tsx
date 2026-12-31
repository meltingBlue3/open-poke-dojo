import { closingLabel } from "../../../hooks/battle/fx/lifecycle";
import { UiIcon } from "@open-poke-dojo/ui";
import { BattleTimerPill, PlayerStatusList, SoloMirrorBar, TurnQuotaStrip } from "../BattleTurnHud";
import type { BattleScreenModel } from "./battleBoardModel";

function renderControls({
  isSoloMirror,
  isPortraitBoard,
  timers,
  seat,
  oppSeat,
  isSpectator,
  ui,
  setRoute,
}: Pick<
  BattleScreenModel,
  | "isSoloMirror"
  | "isPortraitBoard"
  | "timers"
  | "seat"
  | "oppSeat"
  | "isSpectator"
  | "ui"
  | "setRoute"
>) {
  return (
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
}

export function renderBattleHeader(model: BattleScreenModel) {
  const {
    view,
    isSpectator,
    activeMatch,
    seat,
    selfPlayer,
    oppPlayer,
    oppSeat,
    isMyTurn,
    isPortraitBoard,
    isTouchInput,
    isSoloMirror,
    commandPending,
    soloAutoSwitch,
    sidebarCollapsed,
    setActiveSeat,
    setSoloAutoSwitch,
    selfName,
    oppName,
    account,
  } = model;
  const turnBadge = (
    <span className="turn-badge" data-testid="battle-turn-badge">
      {closingLabel(view) ?? (
        <>
          第 {view.turn} 回合 ·{" "}
          {isSpectator
            ? view.current === "A"
              ? activeMatch.seatAName
              : activeMatch.seatBName
            : view.current === seat
              ? "你的回合"
              : "对手回合"}
        </>
      )}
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
  const controls = renderControls(model);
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
  return { turnBadge, quotaStrip, controls, soloBar, playersEl };
}
export type BattleHeader = ReturnType<typeof renderBattleHeader>;
