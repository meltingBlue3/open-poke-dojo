import { CardFace, ModalDialog } from "@open-poke-dojo/ui";
import { modeLabel } from "../../utils/deckHelpers";
import type { ProfileModel } from "./useProfileState";
import styles from "./MatchReplayModal.module.css";

export function MatchReplayModal({
  model,
}: {
  model: ProfileModel & { timelineRecord: NonNullable<ProfileModel["timelineRecord"]> };
}) {
  const { setZoomCard, timelineRecord, setTimelineRecord, replayLoading } = model;

  const keyCards = timelineRecord.keyCardPrintIds
    .map((pid) => timelineRecord.faces?.[pid])
    .filter((card): card is NonNullable<typeof card> => Boolean(card));

  return (
    <ModalDialog
      portal
      size="md"
      cardClassName={styles.card}
      ariaLabel="关键回合复盘时间线"
      closeLabel="关闭复盘时间线"
      testId="replay-timeline-modal"
      onClose={() => setTimelineRecord(null)}
      title={
        <span className={styles.titleRow}>
          <span>关键回合复盘时间线</span>
          <span className="pill pill-blue">{modeLabel(timelineRecord.mode)}</span>
        </span>
      }
      subtitle={
        <span className={styles.subRow}>
          <span>
            {timelineRecord.myDeckName} vs {timelineRecord.opponentDeckName}
          </span>
          <span className={styles.score}>
            奖赏 {timelineRecord.prizeScore.A} : {timelineRecord.prizeScore.B}
          </span>
        </span>
      }
      footer={
        keyCards.length > 0 ? (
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
        ) : undefined
      }
    >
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
    </ModalDialog>
  );
}
