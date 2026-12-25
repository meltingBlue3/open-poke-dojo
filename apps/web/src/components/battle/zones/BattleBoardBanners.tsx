export function BattleBoardBanners({
  isSpectator,
  roomCode,
  pausedReason,
  matchError,
  onExitSpectate,
  onRequestConcede,
}: {
  isSpectator: boolean;
  roomCode?: string | null | undefined;
  pausedReason: string | null;
  matchError: string | null;
  onExitSpectate: () => void;
  onRequestConcede: () => void;
}) {
  return (
    <>
      {isSpectator && (
        <div data-testid="spectator-banner" className="spectator-banner">
          <span>
            观战模式 · 公开视角
            {roomCode ? ` · 房号 ${roomCode}` : ""}
          </span>
          <button type="button" data-testid="exit-spectate-btn" onClick={onExitSpectate}>
            退出观战
          </button>
        </div>
      )}
      {pausedReason && (
        <div role="status" data-testid="battle-paused-banner" className="board-alert-banner warn">
          {pausedReason}
        </div>
      )}
      {!isSpectator && matchError && (
        <div role="alert" data-testid="battle-error-banner" className="board-alert-banner error">
          <span>{matchError}</span>
          <button type="button" onClick={onRequestConcede}>
            结束结算
          </button>
        </div>
      )}
    </>
  );
}
