import { UiIcon } from "@open-poke-dojo/ui";
import type { DeckDetailModel } from "./useLobbyState";

export function LobbyLaunchSection({ model }: { model: DeckDetailModel }) {
  const {
    mode,
    setEditingDeckId,
    setRoute,
    matchError,
    isOnlineAuthed,
    inspectedDeck,
    inspectedLegality,
    inspectedBreakdown,
    canLaunch,
    handleLaunch,
  } = model;
  const canContinueDraft = !inspectedLegality.legal && inspectedBreakdown.total < 60;
  return (
    <div
      style={{
        padding: 14,
        borderTop: "1px solid var(--line)",
        backgroundColor: "var(--surface)",
      }}
    >
      {matchError && (
        <div style={{ fontSize: 12, color: "var(--coral-d)", fontWeight: 700, marginBottom: 8 }}>
          {matchError}
        </div>
      )}
      {canContinueDraft ? (
        <button
          type="button"
          className="btn btn-y"
          data-testid="lobby-continue-builder-btn"
          onClick={() => {
            setEditingDeckId(inspectedDeck.id);
            setRoute("builder");
          }}
          style={{
            width: "100%",
            border: "none",
            borderRadius: 13,
            padding: "12px 16px",
            backgroundColor: "var(--yellow)",
            color: "var(--navy)",
            fontSize: 14.5,
            fontWeight: 900,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <UiIcon name="cards" size={16} />
          继续构筑这套卡组
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-y"
          data-testid="launch-match-btn"
          disabled={!canLaunch}
          onClick={handleLaunch}
          style={{
            width: "100%",
            border: "none",
            borderRadius: 13,
            padding: "12px 16px",
            backgroundColor: canLaunch ? "var(--yellow)" : "var(--line)",
            color: canLaunch ? "var(--navy)" : "var(--ink3)",
            fontSize: 14.5,
            fontWeight: 900,
            cursor: canLaunch ? "pointer" : "not-allowed",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <UiIcon name={canLaunch ? "play" : "lock"} size={16} />
          {!isOnlineAuthed
            ? "请先连接对战服务器"
            : !canLaunch
              ? "当前赛制卡组不可出战"
              : mode === "online_matchmaking"
                ? "开始在线匹配"
                : mode === "solo_mirror"
                  ? "开始双边试牌"
                  : mode === "ai_practice"
                    ? "开始 AI 练习"
                    : "创建好友房并准备"}
        </button>
      )}
    </div>
  );
}
