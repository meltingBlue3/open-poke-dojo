import { TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { BattleHandTray } from "../BattleBoardZones";
import { PlayerLockBadge, resolvePlayerAvatarAttribute } from "../BattleTurnHud";
import type { BattleScreenModel } from "./battleBoardModel";
import type { BattleHeader } from "./BattleHeaderControls";

export function BattleHandBar({
  model,
  header,
}: {
  model: BattleScreenModel;
  header: BattleHeader;
}) {
  const {
    isPortraitBoard,
    view,
    seat,
    selfName,
    account,
    isSoloMirror,
    selfPlayer,
    ui,
    isSpectator,
    isTouchInput,
    catalog,
    handW,
    handStep,
  } = model;
  const { quotaStrip } = header;
  return (
    <>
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
    </>
  );
}
