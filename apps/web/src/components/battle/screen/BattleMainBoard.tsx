import type { CSSProperties } from "react";
import { BattleBoardBanners, BattleCenterSeam } from "../BattleBoardZones";
import { BattleBoardOverlays, renderBoardGuideBanner } from "../BattleBoardOverlays";
import { BattleOpponentHalf } from "./BattleOpponentHalf";
import { BattleSelfHalf } from "./BattleSelfHalf";
import { getGuideBannerProps } from "./battleGuideProps";
import type { BattleScreenModel } from "./battleBoardModel";
import type { BattleHeader } from "./BattleHeaderControls";

export function BattleMainBoard({
  model,
  header,
}: {
  model: BattleScreenModel;
  header: BattleHeader;
}) {
  const {
    boardRef,
    isWideMobile,
    ui,
    scale,
    safeScale,
    isSpectator,
    activeMatch,
    pausedReason,
    matchError,
    exitSpectate,
    isPortraitBoard,
    playmat,
    stadiumCard,
    toolsSuppressed,
    useStadium,
    passAction,
    setZoomCard,
    seat,
    oppPlayer,
    isMyTurn,
    fx,
    handleInspectFieldEntity,
  } = model;
  const { turnBadge } = header;
  const guideBannerCommonProps = getGuideBannerProps(model);
  const mobileGuideBanner = isPortraitBoard ? renderBoardGuideBanner(guideBannerCommonProps) : null;
  return (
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

      <BattleOpponentHalf model={model} header={header} />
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
      <BattleSelfHalf model={model} header={header} />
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
  );
}
