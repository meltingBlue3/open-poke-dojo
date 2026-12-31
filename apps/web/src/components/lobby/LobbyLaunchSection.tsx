import { LobbyEditButton } from "./LobbyEditButton";
import styles from "./LobbyEditButton.module.css";
import { UiIcon } from "@open-poke-dojo/ui";
import type { DeckDetailModel } from "./useLobbyState";

export function LobbyLaunchSection({ model }: { model: DeckDetailModel }) {
  const {
    mode,
    editLobbyDeck,
    matchError,
    isOnlineAuthed,
    inspectedDeck,
    inspectedLegality,
    inspectedBreakdown,
    canLaunch,
    handleLaunch,
  } = model;
  const room = model.activeRoom;
  const friendAction = model.syncingDeck
    ? "正在同步卡组"
    : room
      ? room.ready.includes(model.account.trainerId)
        ? "取消准备"
        : "准备开局"
      : "创建好友房";
  const canContinueDraft = !inspectedLegality.legal && inspectedBreakdown.total < 60;
  return (
    <div className="lobby-launch-bar">
      {matchError && (
        <div className="lobby-error-copy" style={{ marginBottom: 8 }}>
          {matchError}
        </div>
      )}
      <div className={styles.actions}>
        {canContinueDraft ? (
          <button
            type="button"
            className="btn btn-y lobby-launch-btn"
            data-testid="lobby-continue-builder-btn"
            onClick={() => editLobbyDeck(inspectedDeck.id)}
          >
            <UiIcon name="cards" size={16} />
            继续构筑这套卡组
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-y lobby-launch-btn"
            data-testid="launch-match-btn"
            disabled={model.syncingDeck || !canLaunch}
            onClick={handleLaunch}
          >
            <UiIcon name={canLaunch ? "play" : "lock"} size={16} />
            {!isOnlineAuthed
              ? "请先连接对战服务器"
              : !canLaunch
                ? "当前赛制卡组不可出战"
                : mode === "online_matchmaking"
                  ? "开始在线匹配"
                  : mode === "solo_mirror"
                    ? "开始双边试牌"
                    : mode === "ai_practice"
                      ? "开始 AI 练习"
                      : friendAction}
          </button>
        )}
        {!canContinueDraft && <LobbyEditButton deck={inspectedDeck} onEdit={editLobbyDeck} />}
      </div>
    </div>
  );
}
