import { useDojoStore } from "../../../services/dojoStore";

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
  const realtimeStatus = useDojoStore((s) => s.realtimeStatus);
  const serverOnline = useDojoStore((s) => s.serverOnline);
  const sessionInitialized = useDojoStore((s) => s.sessionInitialized);
  const disconnected =
    sessionInitialized &&
    (!serverOnline || realtimeStatus === "offline" || realtimeStatus === "reconnecting");

  return (
    <>
      {disconnected && (
        <div
          role="status"
          data-testid="battle-connection-banner"
          className="board-alert-banner warn"
        >
          {!serverOnline || realtimeStatus === "offline"
            ? "网络连接已断开，恢复后将自动同步当前对局状态。"
            : "实时连接已中断，正在自动重连…"}
        </div>
      )}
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
