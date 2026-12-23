import { PracticeStats } from "../components/PracticeStats";
import { EmptyState } from "../components/EmptyState";
import { useEffect, useState } from "react";
import { catalog } from "../services/catalog";
import type { MatchMode } from "@open-poke-dojo/protocol";
import {
  AVATAR_OPTIONS,
  CARD_BACK_OPTIONS,
  CardBackSvg,
  CardFace,
  COIN_OPTIONS,
  CoinSvg,
  getPlaymatTheme,
  PLAYMAT_OPTIONS,
  TrainerAvatar,
  TrainerGlyph,
  UiIcon,
} from "@open-poke-dojo/ui";
import {
  formatReplayTimelineHighlights,
  useDojoStore,
  type MatchHistoryRecord,
} from "../services/dojoStore";
import { useMatchHistoryQuery, usePrintFaces } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { modeLabel } from "../utils/deckHelpers";

type ProfileSubTab = "card" | "history" | "cosmetics" | "settings";

export function ProfileScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const updateCosmetics = useDojoStore((s) => s.updateCosmetics);
  const updateSettings = useDojoStore((s) => s.updateSettings);
  const logout = useDojoStore((s) => s.logout);
  const showToast = useDojoStore((s) => s.showToast);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const refreshMatchHistory = useDojoStore((s) => s.refreshMatchHistory);
  const fetchMatchReplay = useDojoStore((s) => s.fetchMatchReplay);
  const { data: history } = useMatchHistoryQuery();

  const entry = useDojoStore((s) => s.profileEntry);
  const [subTab, setSubTab] = useState<ProfileSubTab>(entry?.section ?? "card");
  const decks = useDojoStore((s) => s.decks);
  const previewDeck = decks.find((deck) => deck.id === account.defaultDeckId) ?? decks[0];
  // Preview two cards the player actually owns. No discovery sweep on a settings screen.
  const previewIds = previewDeck?.cards.slice(0, 2).map((entry) => entry.printId) ?? [];
  const preview = usePrintFaces(
    previewDeck?.format ?? catalog.formats[0]!,
    previewIds,
    subTab === "cosmetics" && previewIds.length > 0,
  );
  const [previewA, previewB] = previewIds.map((id) => preview.data?.[id]);
  const [editingNick, setEditingNick] = useState(false);
  const [nickDraft, setNickDraft] = useState(account.nickname);
  const [historyFilter, setHistoryFilter] = useState<"all" | MatchMode>("all");
  const [timelineRecord, setTimelineRecord] = useState<MatchHistoryRecord | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);

  useEffect(() => {
    if (subTab === "history") {
      void refreshMatchHistory();
    }
  }, [subTab, refreshMatchHistory]);

  const openReplayModal = async (item: MatchHistoryRecord) => {
    setTimelineRecord(item);
    setReplayLoading(true);
    try {
      const replay = await fetchMatchReplay(item.id);
      if (replay) {
        const highlights = formatReplayTimelineHighlights(
          replay.timeline,
          replay.matchMeta.seatAName,
          replay.matchMeta.seatBName,
          replay.faces,
          {
            mode: replay.matchMeta.mode,
            deckAName: replay.matchMeta.seatADeckName ?? item.myDeckName,
            deckBName: replay.matchMeta.seatBDeckName ?? item.opponentDeckName,
          },
        );
        const mySeat =
          replay.matchMeta.mode === "solo_mirror" ? "A" : (replay.matchMeta.seat ?? "A");
        const alignedPrizeScore =
          mySeat === "B"
            ? { A: replay.result.prizeScore.B, B: replay.result.prizeScore.A }
            : replay.result.prizeScore;
        setTimelineRecord((cur) =>
          cur && cur.id === item.id
            ? {
                ...cur,
                faces: replay.faces,
                prizeScore: alignedPrizeScore,
                stats: replay.result.stats,
                keyCardPrintIds:
                  replay.result.keyCardPrintIds.length > 0
                    ? replay.result.keyCardPrintIds
                    : cur.keyCardPrintIds,
                turnHighlights: highlights,
              }
            : cur,
        );
      }
    } finally {
      setReplayLoading(false);
    }
  };

  useEffect(() => {
    if (!entry) return;
    setSubTab(entry.section);
    if (entry.match) void openReplayModal(entry.match);
    else setTimelineRecord(null);
  }, [entry]);
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

  const filteredHistory = history.filter((item) =>
    historyFilter === "all" ? true : item.mode === historyFilter,
  );

  return (
    <div
      style={{
        padding: 0,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div>
          <div
            style={{
              display: "inline-flex",
              gap: 6,
              backgroundColor: "var(--surface)",
              padding: 4,
              borderRadius: 12,
              border: "1px solid var(--line)",
              marginTop: 10,
            }}
          >
            {(
              [
                { id: "card", label: "名片" },
                { id: "history", label: "战绩" },
                { id: "cosmetics", label: "装扮" },
                { id: "settings", label: "设置" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`profile-tab-${t.id}`}
                onClick={() => setSubTab(t.id)}
                style={{
                  border: "none",
                  borderRadius: 9,
                  padding: "7px 14px",
                  backgroundColor: subTab === t.id ? "var(--navy)" : "transparent",
                  color: subTab === t.id ? "#ffffff" : "var(--ink2)",
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {subTab === "card" && (
          <button
            type="button"
            data-testid="profile-logout-btn"
            onClick={logout}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 10,
              padding: "8px 14px",
              backgroundColor: "var(--surface)",
              color: "var(--coral-d)",
              fontSize: 12.5,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            退出登录
          </button>
        )}
      </header>

      {subTab === "card" && (
        <>
          <section
            className={`prof-hero ${account.avatar === "dark" ? "darkness" : account.avatar}`}
          >
            <TrainerAvatar attribute={account.avatar} size={44} activeTurn />
            <div className="prof-id">
              <h2>{account.nickname}</h2>
              <div className="prof-id-row">
                <button
                  className="pill pill-dark"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(account.trainerId);
                      showToast("已复制训练家编号");
                    } catch {
                      showToast(account.trainerId);
                    }
                  }}
                >
                  {account.trainerId}
                  <UiIcon name="copy" size={12} />
                </button>
                <span className="pill pill-dark">Open Poké Dojo</span>
              </div>
            </div>
            <div className="prof-cos-mini">
              <CardBackSvg backId={account.cosmetics.cardBackId} width={30} />
              <CoinSvg coinId={account.cosmetics.coinId} size={36} />
              <button className="btn btn-y btn-sm" onClick={() => setSubTab("cosmetics")}>
                更换装扮
              </button>
            </div>
          </section>
          <div className="prof-grid">
            <section className="card-box">
              <div className="box-hd">
                <h3>练牌统计</h3>
                <button className="link-btn" onClick={() => setSubTab("history")}>
                  所有战绩
                </button>
              </div>
              <PracticeStats history={history} decks={decks} />
            </section>
            <section className="card-box">
              <div className="box-hd">
                <h3>头像与训练家昵称</h3>
                <span style={{ fontSize: 12, color: "var(--ink3)", fontWeight: 700 }}>
                  11 种官方属性
                </span>
              </div>
              <div className="avatar-picker">
                {AVATAR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    aria-label={opt.name}
                    data-testid={`profile-avatar-opt-${opt.id}`}
                    className={`av-opt av-${opt.id === "dark" ? "darkness" : opt.id} ${account.avatar === opt.id ? "on" : ""}`}
                    onClick={() => updateProfile({ avatar: opt.id })}
                  >
                    <TrainerGlyph attribute={opt.id} />
                  </button>
                ))}
              </div>
              {editingNick ? (
                <form
                  className="nickname-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateProfile({ nickname: nickDraft.trim() || account.nickname });
                    setEditingNick(false);
                    showToast("训练家昵称已更新");
                  }}
                >
                  <input
                    aria-label="训练家昵称"
                    data-testid="profile-nickname-input"
                    maxLength={24}
                    value={nickDraft}
                    onChange={(e) => setNickDraft(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-y btn-sm"
                    data-testid="profile-nickname-save-btn"
                  >
                    保存
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="nickname-edit"
                  data-testid="profile-nickname-edit-btn"
                  onClick={() => {
                    setNickDraft(account.nickname);
                    setEditingNick(true);
                  }}
                >
                  <span>{account.nickname}</span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 12,
                      color: "var(--blue)",
                      fontWeight: 700,
                    }}
                  >
                    修改昵称
                    <UiIcon name="settings" size={14} />
                  </span>
                </button>
              )}
            </section>
          </div>
        </>
      )}
      {/* 2. Match History & T1-Tn Timeline */}
      {subTab === "history" && (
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
      )}

      {/* 3. Free Cosmetics Live Workshop */}
      {subTab === "cosmetics" && (
        <section
          data-testid="cosmetics-workshop"
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "340px 1fr",
            gap: 18,
            alignItems: "start",
          }}
        >
          {/* Live Mini-Board Preview */}
          <div
            data-testid="cosmetics-mini-preview"
            data-preview-playmat={account.cosmetics.playmatId}
            data-preview-cardback={account.cosmetics.cardBackId}
            data-preview-coin={account.cosmetics.coinId}
            style={{
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 16,
              border: "1px solid var(--line)",
              position: isMobile ? "static" : "sticky",
              top: 20,
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 900, marginBottom: 10 }}>
              实时迷你棋盘预览
            </div>
            <div
              style={{
                borderRadius: 16,
                overflow: "hidden",
                border: "1px solid var(--line)",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  background: playmat.opponentGradient,
                  padding: 14,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <CardBackSvg backId={account.cosmetics.cardBackId} width={44} />
                {previewA ? (
                  <CardFace card={previewA} width={56} density="micro" />
                ) : (
                  <CardBackSvg backId={account.cosmetics.cardBackId} width={56} />
                )}
                <CoinSvg coinId={account.cosmetics.coinId} size={42} />
              </div>
              <div style={{ height: 2, backgroundColor: playmat.dividerColor }} />
              <div
                style={{
                  background: playmat.playerGradient,
                  padding: 14,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 16px)", gap: 2 }}>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <CardBackSvg key={i} backId={account.cosmetics.cardBackId} width={16} />
                  ))}
                </div>
                {previewB ? (
                  <CardFace card={previewB} width={62} density="micro" />
                ) : (
                  <CardBackSvg backId={account.cosmetics.cardBackId} width={62} />
                )}
                <CardBackSvg backId={account.cosmetics.cardBackId} width={44} />
              </div>
            </div>
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--ink2)", fontWeight: 600 }}>
              全部装扮免费解锁，选择后立即同步至赛前准备与实战棋盘。
            </div>
          </div>

          {/* 4x3 Cosmetics Selectors */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div
              style={{
                backgroundColor: "var(--surface)",
                borderRadius: 18,
                padding: 16,
                border: "1px solid var(--line)",
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 900, marginBottom: 12 }}>
                卡背（4 款免费矢量）
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
                  gap: 10,
                }}
              >
                {CARD_BACK_OPTIONS.map((opt) => {
                  const active = account.cosmetics.cardBackId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`cosmetic-cardback-${opt.id}`}
                      onClick={() => updateCosmetics({ cardBackId: opt.id })}
                      style={{
                        border: active ? `2.5px solid ${opt.accentHex}` : "1px solid var(--line)",
                        borderRadius: 14,
                        padding: 10,
                        backgroundColor: active ? "var(--surface2)" : "var(--surface)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                        cursor: "pointer",
                      }}
                    >
                      <CardBackSvg backId={opt.id} width={60} />
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--navy)" }}>
                        {opt.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                backgroundColor: "var(--surface)",
                borderRadius: 18,
                padding: 16,
                border: "1px solid var(--line)",
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 900, marginBottom: 12 }}>
                对战桌布（4 款主题）
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
                  gap: 10,
                }}
              >
                {PLAYMAT_OPTIONS.map((opt) => {
                  const active = account.cosmetics.playmatId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`cosmetic-playmat-${opt.id}`}
                      onClick={() => updateCosmetics({ playmatId: opt.id })}
                      style={{
                        border: active ? `2.5px solid ${opt.accentHex}` : "1px solid var(--line)",
                        borderRadius: 14,
                        padding: 10,
                        backgroundColor: active ? "var(--surface2)" : "var(--surface)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      <div
                        style={{
                          height: 48,
                          borderRadius: 10,
                          overflow: "hidden",
                          display: "flex",
                          flexDirection: "column",
                        }}
                      >
                        <div style={{ flex: 1, background: opt.opponentGradient }} />
                        <div style={{ flex: 1, background: opt.playerGradient }} />
                      </div>
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--navy)" }}>
                        {opt.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                backgroundColor: "var(--surface)",
                borderRadius: 18,
                padding: 16,
                border: "1px solid var(--line)",
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 900, marginBottom: 12 }}>
                硬币（4 款 3D 矢量）
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
                  gap: 10,
                }}
              >
                {COIN_OPTIONS.map((opt) => {
                  const active = account.cosmetics.coinId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`cosmetic-coin-${opt.id}`}
                      onClick={() => updateCosmetics({ coinId: opt.id })}
                      style={{
                        border: active ? `2.5px solid ${opt.accentHex}` : "1px solid var(--line)",
                        borderRadius: 14,
                        padding: 10,
                        backgroundColor: active ? "var(--surface2)" : "var(--surface)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                        cursor: "pointer",
                      }}
                    >
                      <CoinSvg coinId={opt.id} size={52} />
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--navy)" }}>
                        {opt.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 4. System Settings */}
      {subTab === "settings" && (
        <section
          style={{
            backgroundColor: "var(--surface)",
            borderRadius: 20,
            padding: isMobile ? 16 : 24,
            border: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            gap: 16,
            maxWidth: 680,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800 }}>对局动效速度</div>
              <div style={{ fontSize: 12, color: "var(--ink2)" }}>
                调整攻击冲撞、抽牌与 AI 回合节奏
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {(
                [
                  { id: "standard", label: "标准" },
                  { id: "fast", label: "快速" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => updateSettings({ animationSpeed: s.id })}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 9,
                    padding: "6px 12px",
                    backgroundColor:
                      account.settings.animationSpeed === s.id ? "var(--navy)" : "var(--surface2)",
                    color: account.settings.animationSpeed === s.id ? "#ffffff" : "var(--navy)",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 14,
                fontWeight: 800,
              }}
            >
              <span>音量大小</span>
              <span>{account.settings.volume}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={account.settings.volume}
              onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 14,
                fontWeight: 800,
              }}
            >
              <span>拖拽与上滑灵敏度</span>
              <span>{account.settings.dragSensitivity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.1}
              value={account.settings.dragSensitivity}
              onChange={(e) => updateSettings({ dragSensitivity: Number(e.target.value) })}
            />
          </label>

          {(
            [
              { key: "autoSkip", label: "自动跳过无操作阶段" },
              { key: "hoverPreview", label: "悬停查看高清卡面预览" },
              { key: "sfxEnabled", label: "对局音效" },
              { key: "bgmEnabled", label: "背景音乐" },
              { key: "allowInvites", label: "允许好友发起切磋邀请" },
              { key: "allowSpectate", label: "允许好友实时观战" },
            ] as const
          ).map((toggle) => (
            <label
              key={toggle.key}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "8px 0",
                borderTop: "1px solid var(--line)",
                fontSize: 14,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <span>{toggle.label}</span>
              <input
                type="checkbox"
                checked={account.settings[toggle.key]}
                onChange={(e) => updateSettings({ [toggle.key]: e.target.checked })}
                style={{ width: 18, height: 18, accentColor: "var(--navy)" }}
              />
            </label>
          ))}
        </section>
      )}

      {/* T1-Tn Turn Timeline Replay Modal */}
      {timelineRecord && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setTimelineRecord(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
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
      )}
    </div>
  );
}
