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
    <div
      data-testid="active-friend-room-card"
      style={{
        backgroundColor: "var(--surface2)",
        borderRadius: 14,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        border: "1.5px solid var(--blue)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--navy)" }}>
          好友房已就绪 · {formatLabel(activeRoom.format)}
        </span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            padding: "2px 8px",
            borderRadius: 999,
            backgroundColor: activeRoom.spectators ? "#e6f8f1" : "var(--surface)",
            color: activeRoom.spectators ? "var(--mint-d)" : "var(--ink2)",
          }}
        >
          {activeRoom.spectators ? "允许观战" : "禁止观战"}
        </span>
      </div>

      <FriendRoomCode model={model} />

      <FriendRoomSeats model={model} />

      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          data-testid="room-ready-btn"
          disabled={!isMeReady && !canLaunch}
          onClick={() => setFriendRoomReady(activeRoom.roomCode, !isMeReady)}
          style={{
            flex: 1,
            border: "none",
            borderRadius: 10,
            padding: "9px 12px",
            backgroundColor: isMeReady ? "var(--mint)" : "var(--yellow)",
            color: "var(--navy)",
            fontSize: 13,
            fontWeight: 900,
            cursor: "pointer",
          }}
        >
          {isMeReady ? "取消准备" : "准备开局"}
        </button>
        <button
          type="button"
          data-testid="room-leave-btn"
          onClick={() => leaveFriendRoom(activeRoom.roomCode)}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "9px 12px",
            backgroundColor: "var(--surface)",
            color: "var(--coral-d)",
            fontSize: 12.5,
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          离开房间
        </button>
      </div>
    </div>
  );
}
