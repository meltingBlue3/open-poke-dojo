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
    <div className="lobby-two-col">
      <div className={`lobby-seat-card ${hostReady ? "is-ready" : ""}`}>
        <div className="lobby-seat-role">房主 (Seat A)</div>
        <div className="lobby-seat-name">{activeRoom.host}</div>
        <div className={`lobby-seat-status ${hostReady ? "is-ready" : ""}`}>
          {hostReady ? "已准备" : "未准备"}
        </div>
      </div>
      <div className={`lobby-seat-card ${guestReady ? "is-ready" : ""}`}>
        <div className="lobby-seat-role">客座 (Seat B)</div>
        <div className="lobby-seat-name">{activeRoom.guest ?? "等待加入..."}</div>
        <div className={`lobby-seat-status ${guestReady ? "is-ready" : ""}`}>
          {activeRoom.guest ? (guestReady ? "已准备" : "未准备") : "空位"}
        </div>
      </div>
    </div>
  );
}
