import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchWaiting({ model }: { model: PreMatchModel }) {
  const { activeMatch, commandPending, setActiveSeat, isSpectator, oppSeat, oppName } = model;
  return (
    <div className="pm-card pm-waiting-panel">
      <div className="pm-waiting-text">
        {isSpectator
          ? "正在观战赛前准备，等待双方完成开局布阵..."
          : `等待 ${oppName} 完成赛前准备...`}
      </div>
      {!isSpectator && activeMatch.mode === "solo_mirror" && (
        <button
          type="button"
          data-testid="switch-to-pending-seat-btn"
          className="pm-waiting-switch-btn"
          disabled={commandPending}
          onClick={() => setActiveSeat(oppSeat)}
        >
          切换至 {oppName} 进行操作
        </button>
      )}
    </div>
  );
}
