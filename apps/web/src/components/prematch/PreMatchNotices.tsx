import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchNotices({ model }: { model: PreMatchModel }) {
  const { activeMatch, matchError, pausedReason, concedeMatch, isSpectator, view } = model;
  return (
    <>
      {/* Spectator Mode Banner */}
      {isSpectator && (
        <div
          data-testid="spectator-banner"
          style={{
            width: "min(94vw, 600px)",
            backgroundColor: "rgba(27,42,74,0.92)",
            color: "#ffffff",
            borderRadius: 14,
            padding: "10px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          <span>观战模式 · 公开视角（仅展示双方公开场上状态）</span>
          {activeMatch.roomCode && (
            <span style={{ color: "var(--yellow)" }}>房号 {activeMatch.roomCode}</span>
          )}
        </div>
      )}

      {/* Unresolved Ruling Safe Pause Notice */}
      {pausedReason && (
        <div
          role="status"
          data-testid="battle-paused-banner"
          style={{
            width: "min(94vw, 600px)",
            backgroundColor: "#fffbeb",
            border: "1.5px solid var(--yellow-d)",
            color: "var(--navy)",
            borderRadius: 14,
            padding: "10px 14px",
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          {pausedReason}
        </div>
      )}

      {/* AI / Engine Error Recovery Banner */}
      {matchError && (
        <div
          role="alert"
          data-testid="prematch-error-banner"
          style={{
            width: "min(94vw, 600px)",
            backgroundColor: "#fff1f2",
            border: "1.5px solid var(--coral)",
            color: "var(--coral-d)",
            borderRadius: 14,
            padding: "10px 14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700 }}>{matchError}</span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={concedeMatch}
              style={{
                border: "1px solid var(--coral)",
                borderRadius: 9,
                padding: "6px 12px",
                backgroundColor: "#ffffff",
                color: "var(--coral-d)",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              结束对局
            </button>
          </div>
        </div>
      )}

      {/* Mulligan Notice if any occurred */}
      {view.mulligans.length > 0 && (
        <div
          style={{
            backgroundColor: "rgba(27,42,74,0.88)",
            color: "#ffffff",
            padding: "8px 14px",
            borderRadius: 12,
            fontSize: 12.5,
            fontWeight: 700,
          }}
        >
          本局触发 {view.mulligans.length} 次起手无基础宝可梦重抽（Mulligan），已展示手牌并重洗
        </div>
      )}
    </>
  );
}
