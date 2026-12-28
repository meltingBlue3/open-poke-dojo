import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchNotices({ model }: { model: PreMatchModel }) {
  const { activeMatch, matchError, pausedReason, concedeMatch, isSpectator, view } = model;
  return (
    <>
      {isSpectator && (
        <div data-testid="spectator-banner" className="pm-notice-banner spectator">
          <span>观战模式 · 公开视角（仅展示双方公开场上状态）</span>
          {activeMatch.roomCode && (
            <span className="pm-notice-room">房号 {activeMatch.roomCode}</span>
          )}
        </div>
      )}

      {pausedReason && (
        <div role="status" data-testid="battle-paused-banner" className="pm-notice-banner paused">
          {pausedReason}
        </div>
      )}

      {matchError && (
        <div role="alert" data-testid="prematch-error-banner" className="pm-notice-banner error">
          <span className="pm-notice-error-text">{matchError}</span>
          <div className="pm-notice-actions">
            <button type="button" onClick={concedeMatch} className="pm-notice-concede-btn">
              结束对局
            </button>
          </div>
        </div>
      )}

      {view.mulligans.length > 0 && (
        <div className="pm-notice-banner mulligan">
          本局触发 {view.mulligans.length} 次起手无基础宝可梦重抽（Mulligan），已展示手牌并重洗
        </div>
      )}
    </>
  );
}
