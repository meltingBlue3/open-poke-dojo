import { UiIcon } from "@open-poke-dojo/ui";
import type { LobbyModel } from "./useLobbyState";

export function FriendRoomCode({
  model,
}: {
  model: LobbyModel & { activeRoom: NonNullable<LobbyModel["activeRoom"]> };
}) {
  const { activeRoom, showToast } = model;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: "var(--surface)",
        padding: "8px 12px",
        borderRadius: 10,
        border: "1px solid var(--line)",
      }}
    >
      <span
        data-testid="friend-room-code"
        style={{ fontSize: 20, fontWeight: 900, letterSpacing: "0.08em" }}
      >
        {activeRoom.roomCode}
      </span>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(activeRoom.roomCode).catch(() => undefined);
          showToast(`已复制房号 ${activeRoom.roomCode}`);
        }}
        style={{
          border: "none",
          background: "none",
          color: "var(--blue)",
          fontWeight: 700,
          fontSize: 12,
          cursor: "pointer",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        <UiIcon name="copy" size={14} /> 复制
      </button>
    </div>
  );
}
