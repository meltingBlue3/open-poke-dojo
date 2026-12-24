import { BattleRightSidebar, BattleCollapsedChrome } from "../BattleBoardZones";
import type { ReactElement } from "react";
import type { BattleScreenModel } from "./battleBoardModel";
import type { BattleHeader } from "./BattleHeaderControls";

export function BattleDesktopRail({
  model,
  header,
  inspectorEl,
}: {
  model: BattleScreenModel;
  header: BattleHeader;
  inspectorEl: ReactElement;
}) {
  const {
    isPortraitBoard,
    sidebarCollapsed,
    sidebarWidth,
    isSpectator,
    activeMatch,
    ui,
    catalog,
    setSidebarCollapsed,
    setZoomCard,
    isSoloMirror,
    seat,
    oppSeat,
    selfName,
    oppName,
    selfPlayer,
    oppPlayer,
    view,
    account,
    timers,
    forcePureArena,
    setRoute,
  } = model;
  const { controls, soloBar, playersEl, quotaStrip } = header;
  return (
    <>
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
    </>
  );
}
