import type { CSSProperties } from "react";
import { DragPreview } from "../hooks/useBattleGesture";
import { useBattleScreenSession } from "../components/battle/screen/useBattleScreenSession";
import { getBattleBoardModel } from "../components/battle/screen/battleBoardModel";
import { renderBattleHeader } from "../components/battle/screen/BattleHeaderControls";
import { renderInspector } from "../components/battle/screen/BattleInspector";
import { createBattleContextMenu } from "../components/battle/screen/battleContextMenu";
import { BattleMainBoard } from "../components/battle/screen/BattleMainBoard";
import { BattleDesktopRail } from "../components/battle/screen/BattleDesktopRail";
import { BattleScreenModals } from "../components/battle/screen/BattleScreenModals";
import { renderCoinToast } from "../components/battle/screen/BattleCoinToast";
import "./battle.css";
import "../components/battle/battleBoardPolish.css";
import "../components/battle/battleInspector.css";
import "../components/battle/battlePrompts.css";

export function BattleScreen() {
  const session = useBattleScreenSession();
  const { activeMatch, env, setRoute } = session;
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
  const model = getBattleBoardModel(session, activeMatch, env);
  const {
    isPortraitBoard,
    isTouchInput,
    sidebarCollapsed,
    isSpectator,
    playmatTone,
    effectiveSidebarWidth,
    playmat,
    account,
    ui,
    setZoomCard,
    catalog,
    handleInspectFieldEntity,
    view,
  } = model;
  const header = renderBattleHeader(model);
  const inspectorEl = renderInspector(model);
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
      onContextMenu={createBattleContextMenu(ui, catalog, setZoomCard, handleInspectFieldEntity)}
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
      <BattleMainBoard model={model} header={header} />
      <BattleDesktopRail model={model} header={header} inspectorEl={inspectorEl} />
      <BattleScreenModals model={model} inspectorEl={inspectorEl} />
      {renderCoinToast(model)}
    </div>
  );
}
