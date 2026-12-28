import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import type { MatchMode } from "@open-poke-dojo/protocol";
import type { MatchHistoryRecord } from "../../services/dojoStore";
import { modeLabel } from "../../utils/deckHelpers";
import { EmptyState } from "../EmptyState";
import type { ProfileModel } from "./useProfileState";

const HISTORY_FILTERS: readonly { id: "all" | MatchMode; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "online_matchmaking", label: "在线匹配" },
  { id: "friend_room", label: "好友房" },
  { id: "solo_mirror", label: "双边试牌" },
  { id: "ai_practice", label: "AI 练习" },
];

function resolveHistoryOutcome(item: MatchHistoryRecord): {
  badge: string;
  tone: string;
  subtitle: string;
} {
  if (item.mode === "solo_mirror") {
    if (item.winnerSeat === "draw" || item.result === "draw") {
      return {
        badge: "平局",
        tone: "is-draw",
        subtitle: `平局 · ${item.dateLabel}`,
      };
    }
    const bWon = item.winnerSeat === "B" || (!item.winnerSeat && item.result === "loss");
    return {
      badge: bWon ? "B 胜" : "A 胜",
      tone: bWon ? "is-seat-b" : "is-seat-a",
      subtitle: `${bWon ? item.opponentDeckName : item.myDeckName} 胜出 · ${item.dateLabel}`,
    };
  }
  if (item.result === "win") {
    return {
      badge: "胜",
      tone: "is-win",
      subtitle: `对手 ${item.opponentName} · ${item.dateLabel}`,
    };
  }
  if (item.result === "loss") {
    return {
      badge: "负",
      tone: "is-loss",
      subtitle: `对手 ${item.opponentName} · ${item.dateLabel}`,
    };
  }
  return {
    badge: "平",
    tone: "is-draw",
    subtitle: `对手 ${item.opponentName} · ${item.dateLabel}`,
  };
}

export function ProfileHistorySection({ model }: { model: ProfileModel }) {
  const { history, historyFilter, setHistoryFilter, openReplayModal, filteredHistory } = model;

  return (
    <section className="prof-history-section">
      <div className="prof-history-filters" role="group" aria-label="按模式筛选战绩">
        {HISTORY_FILTERS.map((f) => {
          const count =
            f.id === "all" ? history.length : history.filter((item) => item.mode === f.id).length;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={historyFilter === f.id}
              className={historyFilter === f.id ? "prof-filter-pill is-active" : "prof-filter-pill"}
              onClick={() => setHistoryFilter(f.id)}
            >
              <span>{f.label}</span>
              {count > 0 && <small>{count}</small>}
            </button>
          );
        })}
      </div>

      <div data-testid="match-history-list" className="prof-history-list">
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
            const outcome = resolveHistoryOutcome(item);
            const keyFaces = item.keyCardPrintIds
              .map((pid) => item.faces?.[pid])
              .filter((face): face is NonNullable<typeof face> => Boolean(face))
              .slice(0, 3);

            return (
              <button
                key={item.id}
                type="button"
                className={`prof-history-card ${outcome.tone}`}
                data-testid={`history-item-${item.id}`}
                onClick={() => void openReplayModal(item)}
              >
                <span className={`prof-outcome-tag ${outcome.tone}`}>{outcome.badge}</span>

                <div className="prof-history-main">
                  <div className="prof-history-title">
                    {item.myDeckName} <span className="prof-vs-sep">vs</span>{" "}
                    {item.opponentDeckName}
                  </div>
                  <div className="prof-history-meta">
                    <span className="pill pill-blue">{modeLabel(item.mode)}</span>
                    <span>{outcome.subtitle}</span>
                  </div>
                </div>

                {keyFaces.length > 0 && (
                  <div className="prof-history-thumbs" aria-hidden="true">
                    {keyFaces.map((face) => (
                      <CardFace key={face.printId} card={face} width={30} density="micro" />
                    ))}
                  </div>
                )}

                <div className="prof-history-score-col">
                  <div className={`prof-history-score ${outcome.tone}`}>
                    {item.prizeScore.A} : {item.prizeScore.B}
                  </div>
                  <span className="prof-history-cta">
                    查看复盘
                    <UiIcon name="chevron-right" size={12} />
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
