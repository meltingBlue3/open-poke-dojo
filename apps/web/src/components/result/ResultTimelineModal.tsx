import { useEffect } from "react";
import { createPortal } from "react-dom";
import { UiIcon } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";

export interface ResultReplayStep {
  turn: number;
  actor: string;
  summary: string;
}

export function ResultTimelineModal({
  open,
  loading,
  modePill,
  seatNames,
  scoreDisplay,
  remoteSteps,
  fallbackLogs,
  onClose,
}: {
  open: boolean;
  loading: boolean;
  modePill: string;
  seatNames: [string, string];
  scoreDisplay: string;
  remoteSteps: ResultReplayStep[] | null;
  fallbackLogs: BattleLogEntry[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const hasRemote = Boolean(remoteSteps && remoteSteps.length > 0);
  const hasFallback = fallbackLogs.length > 0;

  return createPortal(
    <div className="res-modal-shade" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="对局复盘时间线"
        data-testid="result-timeline-panel"
        className="res-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="res-modal-head">
          <div className="res-modal-title-wrap">
            <div className="res-modal-title-row">
              <h3>关键回合复盘时间线</h3>
              <span className="pill pill-blue">{modePill}</span>
            </div>
            <div className="res-modal-sub">
              <span>
                {seatNames[0]} vs {seatNames[1]}
              </span>
              <span className="res-modal-score">奖赏 {scoreDisplay}</span>
            </div>
          </div>
          <button
            type="button"
            className="res-modal-close"
            aria-label="关闭对局复盘"
            onClick={onClose}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>

        <div className="res-modal-body">
          {loading && !hasRemote && !hasFallback ? (
            <div className="res-timeline-empty" role="status">
              正在加载服务端公开复盘时间线…
            </div>
          ) : hasRemote ? (
            <ol className="res-timeline-list">
              {remoteSteps!.map((step, idx) => (
                <li key={`rr-${idx}`} className="res-timeline-item">
                  <div className="res-timeline-item-hd">
                    <span className="res-timeline-turn">T{step.turn}</span>
                    {step.actor && <span className="res-timeline-actor">{step.actor}</span>}
                  </div>
                  <div className="res-timeline-text">{step.summary}</div>
                </li>
              ))}
            </ol>
          ) : hasFallback ? (
            <ol className="res-timeline-list">
              {fallbackLogs.map((log) => (
                <li key={log.id} className="res-timeline-item">
                  <div className="res-timeline-item-hd">
                    <span className="res-timeline-turn">T{log.turn}</span>
                  </div>
                  <div className="res-timeline-text">{log.text}</div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="res-timeline-empty">暂无公开复盘事件。</div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
