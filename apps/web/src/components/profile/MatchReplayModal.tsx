import { useEffect } from "react";
import { createPortal } from "react-dom";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { modeLabel } from "../../utils/deckHelpers";
import type { ProfileModel } from "./useProfileState";

export function MatchReplayModal({
  model,
}: {
  model: ProfileModel & { timelineRecord: NonNullable<ProfileModel["timelineRecord"]> };
}) {
  const { setZoomCard, timelineRecord, setTimelineRecord, replayLoading } = model;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTimelineRecord(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTimelineRecord]);

  if (typeof document === "undefined") return null;

  const keyCards = timelineRecord.keyCardPrintIds
    .map((pid) => timelineRecord.faces?.[pid])
    .filter((card): card is NonNullable<typeof card> => Boolean(card));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="关键回合复盘时间线"
      className="prof-modal-shade"
      onClick={() => setTimelineRecord(null)}
    >
      <div
        data-testid="replay-timeline-modal"
        className="prof-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="prof-modal-head">
          <div className="prof-modal-title-wrap">
            <div className="prof-modal-title-row">
              <h3>关键回合复盘时间线</h3>
              <span className="pill pill-blue">{modeLabel(timelineRecord.mode)}</span>
            </div>
            <div className="prof-modal-sub">
              <span>
                {timelineRecord.myDeckName} vs {timelineRecord.opponentDeckName}
              </span>
              <span className="prof-modal-score">
                奖赏 {timelineRecord.prizeScore.A} : {timelineRecord.prizeScore.B}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="prof-modal-close"
            aria-label="关闭复盘时间线"
            onClick={() => setTimelineRecord(null)}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>

        <div className="prof-replay-body">
          {replayLoading ? (
            <div className="prof-replay-status" role="status">
              正在加载服务端公开复盘时间线…
            </div>
          ) : timelineRecord.turnHighlights.length === 0 ? (
            <div className="prof-replay-empty">
              本局未产生公开招式/训练家操作记录（奖赏比分 {timelineRecord.prizeScore.A} :{" "}
              {timelineRecord.prizeScore.B}）。
            </div>
          ) : (
            <ol className="prof-replay-steps">
              {timelineRecord.turnHighlights.map((step, idx) => (
                <li key={idx} className="prof-replay-step">
                  <div className="prof-replay-step-head">
                    <span className="prof-replay-turn">T{step.turn}</span>
                    <span className="prof-replay-actor">{step.actor}</span>
                  </div>
                  <div className="prof-replay-summary">{step.summary}</div>
                </li>
              ))}
            </ol>
          )}
        </div>

        {keyCards.length > 0 && (
          <div className="prof-replay-cards">
            <span className="prof-replay-cards-label">关键卡牌</span>
            <div className="prof-replay-cards-row">
              {keyCards.map((c) => (
                <CardFace
                  key={c.printId}
                  card={c}
                  width={88}
                  density="compact"
                  onClick={() => setZoomCard(c)}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
