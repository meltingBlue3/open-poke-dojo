import type { CSSProperties } from "react";
import { DragPreview } from "../hooks/useBattleGesture";
import { useBattleScreenSession } from "../components/battle/screen/useBattleScreenSession";
import { getBattleBoardModel } from "../components/battle/screen/battleBoardModel";
import { renderBattleHeader } from "../components/battle/screen/BattleHeaderControls";
import { renderInspector } from "../components/battle/screen/BattleInspector";
import { createBattleContextMenu } from "../components/battle/screen/battleContextMenu";
import { BattleMainBoard } from "../components/battle/screen/BattleMainBoard";
import { BattleFxLayer } from "../components/battle/fx/BattleFxLayer";
import { BattleDesktopRail } from "../components/battle/screen/BattleDesktopRail";
import { BattleScreenModals } from "../components/battle/screen/BattleScreenModals";
import { renderCoinToast } from "../components/battle/screen/BattleCoinToast";
import "./battle.css";
import "../components/battle/battleBoardPolish.css";
import "../components/battle/battleInspector.css";
import "../components/battle/battlePrompts.css";
import playmatStyles from "../components/battle/fx/playmat.module.css";
import feedback from "../components/battle/fx/feedback.module.css";

export function BattleScreen({
  opening = false,
  closing = false,
}: {
  opening?: boolean;
  closing?: boolean;
}) {
  const session = useBattleScreenSession(opening);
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
      className={[
        "match",
        isPortraitBoard ? "mobile-match" : "web-match",
        playmatStyles.screen,
        feedback.match,
      ].join(" ")}
      data-testid="battle-screen"
      inert={closing}
      data-closing={closing || undefined}
      data-touch={isTouchInput ? "true" : "false"}
      data-board-layout={isPortraitBoard ? "portrait" : "landscape"}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      data-spectator={isSpectator ? "true" : "false"}
      data-playmat-tone={playmatTone}
      data-anim={account.settings.animationSpeed}
      style={
        {
          "--fx-speed": model.fx.speed,
          "--battle-scale": model.safeScale,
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
        if (face?.closest("[data-fx-pending]")) {
          ui.setHoverPrint(null);
          return;
        }
        ui.setHoverPrint(face?.dataset.cardPrintId ?? null);
      }}
      onPointerLeave={() => ui.setHoverPrint(null)}
      onPointerDownCapture={(e) => {
        model.fx.revealPending(e.target);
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
      <BattleFxLayer model={model} />
      <BattleDesktopRail model={model} header={header} inspectorEl={inspectorEl} />
      {!closing && <BattleScreenModals model={model} inspectorEl={inspectorEl} />}
      {renderCoinToast(model)}
    </div>
  );
}
