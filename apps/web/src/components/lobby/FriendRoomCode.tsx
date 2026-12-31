import { UiIcon } from "@open-poke-dojo/ui";
import type { LobbyModel } from "./useLobbyState";

export function FriendRoomCode({
  model,
}: {
  model: LobbyModel & { activeRoom: NonNullable<LobbyModel["activeRoom"]> };
}) {
  const { activeRoom, showToast } = model;
  const copy = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(message);
    } catch {
      showToast("复制失败，请手动复制房号：" + activeRoom.roomCode);
    }
  };
  return (
    <div className="lobby-room-code-box">
      <span data-testid="friend-room-code" className="lobby-room-code-val">
        {activeRoom.roomCode}
      </span>
      <button
        type="button"
        className="lobby-room-copy-btn"
        onClick={() => {
          void copy(activeRoom.roomCode, `已复制房号 ${activeRoom.roomCode}`);
        }}
      >
        <UiIcon name="copy" size={14} /> 复制
      </button>
      <button
        type="button"
        className="lobby-room-copy-btn"
        data-testid="copy-room-link-btn"
        onClick={() => {
          const shareUrl = `${window.location.origin}/play?room=${encodeURIComponent(activeRoom.roomCode)}`;
          void copy(shareUrl, `已复制好友房邀请链接（${activeRoom.roomCode}）`);
        }}
      >
        <UiIcon name="share" size={14} /> 链接
      </button>
    </div>
  );
}
