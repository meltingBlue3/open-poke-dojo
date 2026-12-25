import type { LobbyModel } from "./useLobbyState";
import { FriendRoomJoin } from "./FriendRoomJoin";
import { ActiveFriendRoom } from "./ActiveFriendRoom";

export function FriendRoomControls({ model }: { model: LobbyModel }) {
  const {
    isMobile,
    activeRoom,
    createFriendRoom,
    matchError,
    format,
    allowSpectators,
    setAllowSpectators,
    mobileDrawerOpen,
    isOnlineAuthed,
    deckA,
    canLaunch,
  } = model;
  if (!isOnlineAuthed) return <p>请先连接对战服务器。</p>;
  if (activeRoom) return <ActiveFriendRoom model={{ ...model, activeRoom }} />;
  return (
    <div
      style={{
        backgroundColor: "var(--surface2)",
        borderRadius: 14,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <span style={{ fontSize: 12.5, fontWeight: 800 }}>创建或加入实时好友房</span>

      <label
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 12.5,
          fontWeight: 700,
          color: "var(--ink2)",
          cursor: "pointer",
        }}
      >
        <span>允许公开观战</span>
        <input
          type="checkbox"
          data-testid="room-spectators-checkbox"
          checked={allowSpectators}
          onChange={(e) => setAllowSpectators(e.target.checked)}
          style={{ width: 16, height: 16, accentColor: "var(--navy)" }}
        />
      </label>

      <button
        type="button"
        data-testid="create-room-btn"
        disabled={!canLaunch}
        onClick={() => deckA && void createFriendRoom(deckA.id, format, allowSpectators)}
        style={{
          width: "100%",
          border: "none",
          borderRadius: 10,
          padding: "9px 12px",
          backgroundColor: canLaunch ? "var(--yellow)" : "var(--line)",
          color: canLaunch ? "var(--navy)" : "var(--ink3)",
          fontSize: 13,
          fontWeight: 900,
          cursor: canLaunch ? "pointer" : "not-allowed",
        }}
      >
        创建 6 位房号好友房
      </button>

      <FriendRoomJoin model={model} />
      {matchError && isMobile && !mobileDrawerOpen && (
        <div style={{ fontSize: 12, color: "var(--coral-d)", fontWeight: 700 }}>{matchError}</div>
      )}
    </div>
  );
}
