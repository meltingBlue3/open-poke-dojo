import { useEffect, useState } from "react";
import { CARD_CATALOG } from "@open-poke-dojo/cards";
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
  UiIcon,
} from "@open-poke-dojo/ui";
import {
  formatReplayTimelineHighlights,
  useDojoStore,
  type MatchHistoryRecord,
} from "../services/dojoStore";
import { useMatchHistoryQuery } from "../services/queries";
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

  const [subTab, setSubTab] = useState<ProfileSubTab>("card");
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
    if (!item.isRemote) return;
    setReplayLoading(true);
    try {
      const replay = await fetchMatchReplay(item.id);
      if (replay) {
        const highlights = formatReplayTimelineHighlights(
          replay.timeline,
          replay.matchMeta.seatAName,
          replay.matchMeta.seatBName,
        );
        setTimelineRecord((cur) =>
          cur && cur.id === item.id
            ? {
                ...cur,
                prizeScore: replay.result.prizeScore,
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

  const avatarMeta = AVATAR_OPTIONS.find((a) => a.id === account.avatar) ?? AVATAR_OPTIONS[1]!;
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

  const filteredHistory = history.filter((item) =>
    historyFilter === "all" ? true : item.mode === historyFilter,
  );

  return (
    <div
      style={{
        padding: isMobile ? "14px 14px 20px" : "24px 32px 32px",
        maxWidth: 1120,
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
          <h1 style={{ margin: 0, fontSize: isMobile ? 20 : 24, fontWeight: 900 }}>个人中心</h1>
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
        <button
          type="button"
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
      </header>

      {/* 1. Trainer Card */}
      {subTab === "card" && (
        <section
          style={{
            borderRadius: 22,
            padding: isMobile ? 18 : 26,
            background: `linear-gradient(135deg, ${avatarMeta.softHex} 0%, #ffffff 60%)`,
            border: `1.5px solid ${avatarMeta.hex}55`,
            display: "flex",
            flexDirection: "column",
            gap: 20,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <TrainerAvatar attribute={account.avatar} size={64} activeTurn />
              <div>
                {editingNick ? (
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      type="text"
                      maxLength={24}
                      value={nickDraft}
                      onChange={(e) => setNickDraft(e.target.value)}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 9,
                        padding: "5px 10px",
                        fontSize: 15,
                        fontWeight: 800,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        updateProfile({ nickname: nickDraft.trim() || account.nickname });
                        setEditingNick(false);
                        showToast("训练家昵称已更新");
                      }}
                      style={{
                        border: "none",
                        borderRadius: 9,
                        padding: "5px 12px",
                        backgroundColor: "var(--navy)",
                        color: "#fff",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      保存
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>{account.nickname}</h2>
                    <button
                      type="button"
                      onClick={() => {
                        setNickDraft(account.nickname);
                        setEditingNick(true);
                      }}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 8,
                        padding: "3px 8px",
                        backgroundColor: "var(--surface)",
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      改昵称
                    </button>
                  </div>
                )}

                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 800, color: avatarMeta.hex }}>
                    {account.trainerId}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(account.trainerId).catch(() => undefined);
                      showToast(`已复制训练家编号 ${account.trainerId}`);
                    }}
                    style={{
                      border: "none",
                      background: "none",
                      color: "var(--blue)",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                    }}
                  >
                    <UiIcon name="copy" size={13} /> 复制编号
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ink2)", marginBottom: 10 }}>
              切换属性矢量头像（名片主题同步变色）
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(6, 1fr)",
                gap: 10,
              }}
            >
              {AVATAR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateProfile({ avatar: opt.id })}
                  style={{
                    border:
                      account.avatar === opt.id ? `2px solid ${opt.hex}` : "1px solid var(--line)",
                    borderRadius: 14,
                    padding: "10px 6px",
                    backgroundColor: account.avatar === opt.id ? opt.softHex : "var(--surface)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 6,
                    cursor: "pointer",
                  }}
                >
                  <TrainerAvatar attribute={opt.id} size={40} />
                  <span style={{ fontSize: 11.5, fontWeight: 700 }}>{opt.name.slice(0, 2)}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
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
              <div
                style={{
                  backgroundColor: "var(--surface)",
                  borderRadius: 16,
                  padding: 24,
                  textAlign: "center",
                  color: "var(--ink2)",
                  fontSize: 13.5,
                }}
              >
                暂无符合条件的对局记录。
              </div>
            ) : (
              filteredHistory.map((item) => (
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
                      {modeLabel(item.mode)} · 对手 {item.opponentName} · {item.dateLabel}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div
                      style={{
                        fontSize: 15,
                        fontWeight: 900,
                        color: item.result === "win" ? "var(--mint-d)" : "var(--coral-d)",
                      }}
                    >
                      {item.prizeScore.A} : {item.prizeScore.B}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--blue)", fontWeight: 700 }}>
                      查看 T1–Tn 复盘
                    </div>
                  </div>
                </button>
              ))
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
                {CARD_CATALOG[12713] && (
                  <CardFace card={CARD_CATALOG[12713]!} width={56} density="micro" />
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
                {CARD_CATALOG[32003] && (
                  <CardFace card={CARD_CATALOG[32003]!} width={62} density="micro" />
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
                const c = CARD_CATALOG[pid];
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
