import { normalizeRoomCode } from "../../utils/roomCode";
import type { LobbyModel } from "./useLobbyState";

export function FriendRoomJoin({ model }: { model: LobbyModel }) {
  const { joinFriendRoom, spectateFriendRoom, format, joinCode, setJoinCode, deckA, canLaunch } =
    model;
  return (
    <div className="lobby-room-join-row">
      <input
        type="text"
        className="field-control field-control-compact lobby-room-join-input"
        data-testid="join-room-code-input"
        value={joinCode}
        onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
        placeholder="输入 6 位房号（如 482-915）"
      />
      <button
        type="button"
        className="lobby-room-join-btn"
        data-testid="join-room-btn"
        disabled={!canLaunch || !joinCode.trim()}
        onClick={() => deckA && void joinFriendRoom(joinCode, deckA.id, format)}
      >
        加入
      </button>
      <button
        type="button"
        className="lobby-room-spectate-btn"
        data-testid="spectate-room-btn"
        disabled={!joinCode.trim()}
        onClick={() => void spectateFriendRoom(joinCode)}
      >
        观战
      </button>
    </div>
  );
}
