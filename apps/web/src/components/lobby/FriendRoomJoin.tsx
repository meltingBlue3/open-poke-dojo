import type { LobbyModel } from "./useLobbyState";

export function FriendRoomJoin({ model }: { model: LobbyModel }) {
  const { joinFriendRoom, spectateFriendRoom, format, joinCode, setJoinCode, deckA, canLaunch } =
    model;
  return (
    <div style={{ display: "flex", gap: 6 }}>
      <input
        type="text"
        className="field-control field-control-compact"
        data-testid="join-room-code-input"
        value={joinCode}
        onChange={(e) => setJoinCode(e.target.value)}
        placeholder="输入 6 位房号（如 482-915）"
        style={{
          flex: 1,
          minWidth: 0,
          borderRadius: 9,
        }}
      />
      <button
        type="button"
        data-testid="join-room-btn"
        disabled={!canLaunch || !joinCode.trim()}
        onClick={() => deckA && void joinFriendRoom(joinCode, deckA.id, format)}
        style={{
          border: "none",
          borderRadius: 9,
          padding: "7px 12px",
          backgroundColor: canLaunch && joinCode.trim() ? "var(--navy)" : "var(--line)",
          color: canLaunch && joinCode.trim() ? "#ffffff" : "var(--ink3)",
          fontSize: 12.5,
          fontWeight: 700,
          cursor: canLaunch && joinCode.trim() ? "pointer" : "not-allowed",
        }}
      >
        加入
      </button>
      <button
        type="button"
        data-testid="spectate-room-btn"
        disabled={!joinCode.trim()}
        onClick={() => void spectateFriendRoom(joinCode)}
        style={{
          border: "1px solid var(--line)",
          borderRadius: 9,
          padding: "7px 10px",
          backgroundColor: joinCode.trim() ? "var(--surface)" : "var(--line)",
          color: joinCode.trim() ? "var(--navy)" : "var(--ink3)",
          fontSize: 12.5,
          fontWeight: 800,
          cursor: joinCode.trim() ? "pointer" : "not-allowed",
        }}
      >
        观战
      </button>
    </div>
  );
}
