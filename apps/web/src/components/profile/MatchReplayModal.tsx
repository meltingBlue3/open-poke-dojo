import layers from "../screenLayers.module.css";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function MatchReplayModal({
  model,
}: {
  model: ProfileModel & { timelineRecord: NonNullable<ProfileModel["timelineRecord"]> };
}) {
  const { setZoomCard, timelineRecord, setTimelineRecord, replayLoading } = model;
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={() => setTimelineRecord(null)}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: layers.screenDialog,
        backgroundColor: "rgba(15,25,45,0.64)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        data-testid="replay-timeline-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(94vw, 560px)",
          maxHeight: "84vh",
          backgroundColor: "var(--surface)",
          borderRadius: 22,
          padding: 20,
          overflowY: "auto",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>关键回合复盘时间线</h3>
            <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 2 }}>
              {timelineRecord.myDeckName} vs {timelineRecord.opponentDeckName}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTimelineRecord(null)}
            style={{ border: "none", background: "none", cursor: "pointer" }}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
          {replayLoading ? (
            <div style={{ fontSize: 13, color: "var(--ink2)", padding: "8px 0" }}>
              正在加载服务端公开复盘时间线...
            </div>
          ) : timelineRecord.turnHighlights.length === 0 ? (
            <div
              style={{
                padding: "12px 14px",
                borderRadius: 12,
                backgroundColor: "var(--surface2)",
                fontSize: 13,
                color: "var(--ink2)",
              }}
            >
              本局未产生公开招式/训练家操作记录（奖赏比分 {timelineRecord.prizeScore.A} :{" "}
              {timelineRecord.prizeScore.B}）。
            </div>
          ) : (
            timelineRecord.turnHighlights.map((step, idx) => (
              <div
                key={idx}
                style={{
                  padding: "10px 12px",
                  borderRadius: 12,
                  backgroundColor: "var(--surface2)",
                  borderLeft: "3px solid var(--blue)",
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: "var(--blue)" }}>
                  T{step.turn} · {step.actor}
                </div>
                <div style={{ fontSize: 13, marginTop: 3 }}>{step.summary}</div>
              </div>
            ))
          )}
        </div>

        <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
          {timelineRecord.keyCardPrintIds.map((pid) => {
            const c = timelineRecord.faces?.[pid];
            if (!c) return null;
            return (
              <CardFace
                key={pid}
                card={c}
                width={92}
                density="compact"
                onClick={() => setZoomCard(c)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
