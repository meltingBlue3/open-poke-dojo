import { EmptyState } from "../EmptyState";
import { modeLabel } from "../../utils/deckHelpers";
import type { ProfileModel } from "./useProfileState";

export function ProfileHistorySection({ model }: { model: ProfileModel }) {
  const { history, historyFilter, setHistoryFilter, openReplayModal, filteredHistory } = model;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {(
          [
            { id: "all", label: "全部" },
            { id: "online_matchmaking", label: "在线匹配" },
            { id: "friend_room", label: "好友房" },
            { id: "solo_mirror", label: "双边试牌" },
            { id: "ai_practice", label: "AI 练习" },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setHistoryFilter(f.id)}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 999,
              padding: "6px 14px",
              backgroundColor: historyFilter === f.id ? "var(--navy)" : "var(--surface)",
              color: historyFilter === f.id ? "#ffffff" : "var(--ink2)",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div
        data-testid="match-history-list"
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        {filteredHistory.length === 0 ? (
          <EmptyState
            compact
            testId="history-empty-state"
            icon="history"
            title="暂无符合条件的对局记录"
            description={
              history.length === 0
                ? "完成一局练牌或切磋后，关键回合复盘将自动保存在这里。"
                : "切换上方模式筛选查看其他对局记录。"
            }
          />
        ) : (
          filteredHistory.map((item) => {
            const isSoloMirror = item.mode === "solo_mirror";
            const soloOutcomeLabel =
              item.winnerSeat === "draw" || item.result === "draw"
                ? "平局"
                : item.winnerSeat === "B" || (!item.winnerSeat && item.result === "loss")
                  ? `${item.opponentDeckName} 胜出`
                  : `${item.myDeckName} 胜出`;
            const scoreColor = isSoloMirror
              ? "var(--navy)"
              : item.result === "win"
                ? "var(--mint-d)"
                : item.result === "loss"
                  ? "var(--coral-d)"
                  : "var(--ink2)";
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`history-item-${item.id}`}
                onClick={() => void openReplayModal(item)}
                style={{
                  textAlign: "left",
                  border: "1px solid var(--line)",
                  borderRadius: 16,
                  padding: 14,
                  backgroundColor: "var(--surface)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: "var(--navy)" }}>
                    {item.myDeckName} vs {item.opponentDeckName}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 4 }}>
                    {isSoloMirror
                      ? `${modeLabel(item.mode)} · ${soloOutcomeLabel} · ${item.dateLabel}`
                      : `${modeLabel(item.mode)} · 对手 ${item.opponentName} · ${item.dateLabel}`}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 900,
                      color: scoreColor,
                    }}
                  >
                    {item.prizeScore.A} : {item.prizeScore.B}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--blue)", fontWeight: 700 }}>
                    查看 T1–Tn 复盘
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
