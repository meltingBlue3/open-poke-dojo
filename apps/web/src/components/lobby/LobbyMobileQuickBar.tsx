import { LobbyEditButton } from "./LobbyEditButton";
import { UiIcon } from "@open-poke-dojo/ui";
import type { LobbyModel } from "./useLobbyState";

function quickLaunchLabel(model: LobbyModel): string {
  const { mode, activeRoom, account, isOnlineAuthed, canLaunch } = model;
  if (!isOnlineAuthed) return "待联网";
  if (!canLaunch) return "不可出战";
  if (mode === "online_matchmaking") return "开始匹配";
  if (mode === "solo_mirror") return "开始试牌";
  if (mode === "ai_practice") return "开始练习";
  if (!activeRoom) return "创建好友房";
  if (model.syncingDeck) return "正在同步卡组";
  return activeRoom.ready.includes(account.trainerId) ? "取消准备" : "准备开局";
}

function quickSummarySubtitle(model: LobbyModel): { text: string; tone: "ok" | "warn" | "muted" } {
  const {
    mode,
    deckA,
    deckB,
    aiDifficulty,
    isSingleDeckMirror,
    inspectedLegality,
    inspectedBreakdown,
    canLaunch,
  } = model;
  if (!deckA) return { text: "请先选择出战卡组", tone: "muted" };
  if (inspectedLegality && !inspectedLegality.legal) {
    const total = inspectedBreakdown?.total ?? deckA.cards.reduce((s, c) => s + c.count, 0);
    return {
      text: total < 60 ? `未满 60 张草稿 (${total}/60)` : "当前赛制不可出战",
      tone: "warn",
    };
  }
  if (mode === "solo_mirror") {
    const other =
      model.soloPreviewSlot === "B" ? `A · ${deckA.name}` : `B · ${deckB?.name ?? "未选"}`;
    return {
      text: isSingleDeckMirror ? "镜像内战" : other,
      tone: canLaunch ? "ok" : "warn",
    };
  }
  if (mode === "ai_practice") {
    const diffLabel = aiDifficulty === "beginner" ? "入门 AI" : "战术 AI";
    return {
      text: `${diffLabel} · ${deckB?.name ?? "未选"}`,
      tone: canLaunch ? "ok" : "warn",
    };
  }
  return { text: "60/60", tone: "ok" };
}

export function LobbyMobileQuickBar({ model }: { model: LobbyModel }) {
  const {
    deckA,
    inspectedDeck,
    inspectedLegality,
    inspectedBreakdown,
    canLaunch,
    handleLaunch,
    setMobileDrawerOpen,
    editLobbyDeck,
  } = model;

  if (!deckA) return null;

  const canContinueDraft = Boolean(
    inspectedDeck &&
    inspectedLegality &&
    !inspectedLegality.legal &&
    (inspectedBreakdown?.total ?? 0) < 60,
  );
  const sub = quickSummarySubtitle(model);

  return (
    <div className="lobby-mobile-quickbar" data-testid="lobby-mobile-quick-bar">
      <div className="lobby-mobile-quick-summary">
        <div className="lobby-mobile-quick-title">
          <b>
            {model.mode === "solo_mirror" && model.soloPreviewSlot === "B"
              ? `B · ${inspectedDeck?.name ?? "未选"}`
              : deckA.name}
          </b>
        </div>
        <span
          className={`lobby-mobile-quick-sub ${sub.tone === "ok" ? "is-ok" : sub.tone === "warn" ? "is-warn" : ""}`}
        >
          {sub.text}
        </span>
      </div>

      <div className="lobby-mobile-quick-actions">
        <button
          type="button"
          className="btn btn-line btn-sm"
          data-testid="lobby-mobile-config-btn"
          onClick={() => setMobileDrawerOpen(true)}
        >
          <UiIcon name="sliders" size={14} />
          卡表与配置
        </button>

        {canContinueDraft && inspectedDeck ? (
          <button
            type="button"
            className="btn btn-y btn-sm"
            data-testid="lobby-mobile-quick-launch-btn"
            onClick={() => editLobbyDeck(inspectedDeck.id)}
          >
            <UiIcon name="cards" size={14} />
            继续构筑
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-y btn-sm"
            data-testid="lobby-mobile-quick-launch-btn"
            disabled={!canLaunch || model.syncingDeck}
            onClick={handleLaunch}
          >
            <UiIcon name={canLaunch ? "play" : "lock"} size={14} />
            {quickLaunchLabel(model)}
          </button>
        )}
        {!canContinueDraft && inspectedDeck && (
          <LobbyEditButton deck={inspectedDeck} onEdit={editLobbyDeck} compact />
        )}
      </div>
    </div>
  );
}
