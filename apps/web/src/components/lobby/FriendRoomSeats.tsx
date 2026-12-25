import type { LobbyModel } from "./useLobbyState";

export function FriendRoomSeats({
  model,
}: {
  model: LobbyModel & { activeRoom: NonNullable<LobbyModel["activeRoom"]> };
}) {
  const { activeRoom } = model;
  const hostReady = activeRoom.ready.includes(activeRoom.host);
  const guestReady = Boolean(activeRoom.guest && activeRoom.ready.includes(activeRoom.guest));
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
      <div
        style={{
          backgroundColor: "var(--surface)",
          borderRadius: 10,
          padding: "8px 10px",
          border: hostReady ? "1.5px solid var(--mint)" : "1px solid var(--line)",
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ink2)" }}>房主 (Seat A)</div>
        <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 2 }}>{activeRoom.host}</div>
        <div
          style={{
            fontSize: 11,
            fontWeight: 800,
            marginTop: 2,
            color: hostReady ? "var(--mint-d)" : "var(--ink3)",
          }}
        >
          {hostReady ? "已准备" : "未准备"}
        </div>
      </div>
      <div
        style={{
          backgroundColor: "var(--surface)",
          borderRadius: 10,
          padding: "8px 10px",
          border: guestReady ? "1.5px solid var(--mint)" : "1px solid var(--line)",
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ink2)" }}>客座 (Seat B)</div>
        <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 2 }}>
          {activeRoom.guest ?? "等待加入..."}
        </div>
        <div
          style={{
            fontSize: 11,
            fontWeight: 800,
            marginTop: 2,
            color: guestReady ? "var(--mint-d)" : "var(--ink3)",
          }}
        >
          {activeRoom.guest ? (guestReady ? "已准备" : "未准备") : "空位"}
        </div>
      </div>
    </div>
  );
}
