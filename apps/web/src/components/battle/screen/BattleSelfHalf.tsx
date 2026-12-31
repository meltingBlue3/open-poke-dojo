import { BattleBenchRow, BattlePiles, BattlePrizeTrack } from "../BattleBoardZones";
import { BattleFieldCard } from "../BattleFieldCard";
import { PlayerLockBadge } from "../BattleTurnHud";
import { BattleHandBar } from "./BattleHandBar";
import type { BattleScreenModel } from "./battleBoardModel";
import type { BattleHeader } from "./BattleHeaderControls";

export function BattleSelfHalf({
  model,
  header,
}: {
  model: BattleScreenModel;
  header: BattleHeader;
}) {
  const {
    playmat,
    selfPlayer,
    showFrostedDropZone,
    ui,
    catalog,
    prizeW,
    account,
    selfActiveEntity,
    activeW,
    isPortraitBoard,
    isTouchInput,
    toolsSuppressed,
    fx,
    setZoomCard,
    handleInspectFieldEntity,
    selfBenchSize,
    selfName,
    pileW,
  } = model;
  return (
    <div
      className="table-half own"
      data-turn-owner={model.view.current === model.seat ? "active" : "inactive"}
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

      <div className="table-active" style={{ width: activeW }}>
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
            lungeClass={
              fx.attack?.kind === "lunge" && fx.attack.owner === "self" ? "opd-lunge-up" : ""
            }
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
      <BattleHandBar model={model} header={header} />
    </div>
  );
}
