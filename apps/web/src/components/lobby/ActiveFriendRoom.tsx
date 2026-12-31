import { formatLabel } from "../../utils/deckHelpers";
import type { LobbyModel } from "./useLobbyState";
import { FriendRoomCode } from "./FriendRoomCode";
import { FriendRoomSeats } from "./FriendRoomSeats";

export function ActiveFriendRoom({
  model,
}: {
  model: LobbyModel & { activeRoom: NonNullable<LobbyModel["activeRoom"]> };
}) {
  const { account, activeRoom, leaveFriendRoom, setFriendRoomReady, canLaunch } = model;
  const isMeReady = activeRoom.ready.includes(account.trainerId);
  return (
    <div data-testid="active-friend-room-card" className="lobby-ctrl-box is-room-active">
      <div className="lobby-ctrl-head">
        <span className="lobby-ctrl-title">
          {!activeRoom.guest
            ? "等待好友加入"
            : activeRoom.ready.length === 2
              ? "正在开局"
              : "等待双方准备"}{" "}
          · {formatLabel(activeRoom.format)}
        </span>
        <span className={activeRoom.spectators ? "pill pill-ok" : "pill"}>
          {activeRoom.spectators ? "允许观战" : "禁止观战"}
        </span>
      </div>

      <FriendRoomCode model={model} />

      <FriendRoomSeats model={model} />

      <div className="lobby-room-actions">
        <button
          type="button"
          className={`lobby-room-primary-btn ${isMeReady ? "is-ready" : ""}`}
          data-testid="room-ready-btn"
          disabled={model.syncingDeck || (!isMeReady && !canLaunch)}
          onClick={() => setFriendRoomReady(activeRoom.roomCode, !isMeReady, model.deckA?.id)}
        >
          {model.syncingDeck ? "正在同步卡组" : isMeReady ? "取消准备" : "准备开局"}
        </button>
        <button
          type="button"
          className="lobby-room-leave-btn"
          data-testid="room-leave-btn"
          onClick={() => leaveFriendRoom(activeRoom.roomCode)}
        >
          离开房间
        </button>
      </div>
    </div>
  );
}
