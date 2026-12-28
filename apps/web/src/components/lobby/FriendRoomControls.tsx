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
    <div className="lobby-ctrl-box">
      <span className="lobby-ctrl-title">创建或加入实时好友房</span>

      <label className="lobby-check-row">
        <span>允许公开观战</span>
        <input
          type="checkbox"
          data-testid="room-spectators-checkbox"
          checked={allowSpectators}
          onChange={(e) => setAllowSpectators(e.target.checked)}
        />
      </label>

      <button
        type="button"
        className="lobby-room-primary-btn"
        data-testid="create-room-btn"
        disabled={!canLaunch}
        onClick={() => deckA && void createFriendRoom(deckA.id, format, allowSpectators)}
      >
        创建 6 位房号好友房
      </button>

      <FriendRoomJoin model={model} />
      {matchError && isMobile && !mobileDrawerOpen && (
        <div className="lobby-error-copy">{matchError}</div>
      )}
    </div>
  );
}
