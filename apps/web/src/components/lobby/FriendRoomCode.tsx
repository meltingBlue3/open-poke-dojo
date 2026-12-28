import { UiIcon } from "@open-poke-dojo/ui";
import type { LobbyModel } from "./useLobbyState";

export function FriendRoomCode({
  model,
}: {
  model: LobbyModel & { activeRoom: NonNullable<LobbyModel["activeRoom"]> };
}) {
  const { activeRoom, showToast } = model;
  return (
    <div className="lobby-room-code-box">
      <span data-testid="friend-room-code" className="lobby-room-code-val">
        {activeRoom.roomCode}
      </span>
      <button
        type="button"
        className="lobby-room-copy-btn"
        onClick={() => {
          navigator.clipboard?.writeText(activeRoom.roomCode).catch(() => undefined);
          showToast(`已复制房号 ${activeRoom.roomCode}`);
        }}
      >
        <UiIcon name="copy" size={14} /> 复制
      </button>
    </div>
  );
}
