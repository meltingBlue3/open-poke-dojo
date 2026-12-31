import { BattleBenchRow, BattlePiles, BattlePrizeTrack, TableBack } from "../BattleBoardZones";
import { BattleFieldCard } from "../BattleFieldCard";
import { PlayerLockBadge } from "../BattleTurnHud";
import type { BattleScreenModel } from "./battleBoardModel";
import type { BattleHeader } from "./BattleHeaderControls";

function renderOpponentHand(
  { isPortraitBoard, oppPlayer, opponentBack }: BattleScreenModel,
  { playersEl, controls, soloBar }: BattleHeader,
) {
  return isPortraitBoard ? (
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
  );
}

export function BattleOpponentHalf({
  model,
  header,
}: {
  model: BattleScreenModel;
  header: BattleHeader;
}) {
  const {
    playmat,
    isPortraitBoard,
    oppPlayer,
    opponentBack,
    oppName,
    pileW,
    catalog,
    ui,
    oppBenchSize,
    isTouchInput,
    toolsSuppressed,
    fx,
    setZoomCard,
    handleInspectFieldEntity,
    isTransferTargetStep,
    oppActiveEntity,
    oppActiveCard,
    oppActiveW,
    prizeW,
  } = model;
  return (
    <div
      className="table-half opponent"
      data-turn-owner={model.view.current === model.oppSeat ? "active" : "inactive"}
      style={{
        backgroundImage: `radial-gradient(#ffffff47 1.5px,transparent 1.6px),${playmat.opponentGradient}`,
        color: playmat.textColor,
      }}
    >
      {renderOpponentHand(model, header)}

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

      <div className="table-active" style={{ width: oppActiveW }}>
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
            lungeClass={
              fx.attack?.kind === "lunge" && fx.attack.owner === "opp" ? "opd-lunge-down" : ""
            }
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
  );
}
