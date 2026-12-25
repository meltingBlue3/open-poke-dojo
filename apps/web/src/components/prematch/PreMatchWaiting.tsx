import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchWaiting({ model }: { model: PreMatchModel }) {
  const { activeMatch, commandPending, setActiveSeat, isSpectator, oppSeat, oppName } = model;
  return (
    <div
      style={{
        backgroundColor: "rgba(255,255,255,0.92)",
        color: "var(--navy)",
        borderRadius: 20,
        padding: "20px 28px",
        textAlign: "center",
        boxShadow: "0 14px 36px rgba(27,42,74,0.16)",
      }}
    >
      <div style={{ fontSize: 15, fontWeight: 800 }}>
        {isSpectator
          ? "正在观战赛前准备，等待双方完成开局布阵..."
          : `等待 ${oppName} 完成赛前准备...`}
      </div>
      {!isSpectator && activeMatch.mode === "solo_mirror" && (
        <button
          type="button"
          data-testid="switch-to-pending-seat-btn"
          disabled={commandPending}
          onClick={() => setActiveSeat(oppSeat)}
          style={{
            marginTop: 12,
            border: "none",
            borderRadius: 11,
            padding: "9px 16px",
            backgroundColor: "var(--yellow)",
            color: "var(--navy)",
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          切换至 {oppName} 进行操作
        </button>
      )}
    </div>
  );
}
