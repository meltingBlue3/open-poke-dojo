import { useState } from "react";
import { TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery, useFriendsQuery, useMatchHistoryQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { formatLabel, getDeckBreakdown, modeLabel } from "../utils/deckHelpers";
import { DeckFanCover } from "../components/DeckFanCover";

export function HomeScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const setRoute = useDojoStore((s) => s.setRoute);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const restoreStarterDecks = useDojoStore((s) => s.restoreStarterDecks);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const setEditingDeckId = useDojoStore((s) => s.setEditingDeckId);
  const startMatch = useDojoStore((s) => s.startMatch);
  const triggerDemoInvite = useDojoStore((s) => s.triggerDemoInvite);

  const { data: decks } = useDecksQuery();
  const { data: friends } = useFriendsQuery();
  const { data: history } = useMatchHistoryQuery();

  const [deckPickerOpen, setDeckPickerOpen] = useState(false);

  const activeDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0] ?? null;
  const breakdown = activeDeck ? getDeckBreakdown(activeDeck.cards) : null;
  const onlineFriends = friends.filter((f) => f.status !== "offline");

  const totalMatches = history.length;
  const wins = history.filter((h) => h.result === "win").length;
  const practiceWinRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;

  return (
    <div
      style={{
        padding: isMobile ? "16px 14px 20px" : "24px 32px 32px",
        maxWidth: 1200,
        margin: "0 auto",
      }}
    >
      {/* Header */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 20,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <TrainerAvatar attribute={account.avatar} size={isMobile ? 42 : 48} />
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink2)" }}>
              Open Poké Dojo · 自由练牌道馆
            </div>
            <h1 style={{ margin: "2px 0 0", fontSize: isMobile ? 19 : 23, fontWeight: 900 }}>
              你好，{account.nickname}
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={() => triggerDemoInvite()}
          style={{
            border: "1.5px solid var(--line)",
            backgroundColor: "var(--surface)",
            color: "var(--navy)",
            borderRadius: 11,
            padding: "8px 12px",
            fontSize: 12.5,
            fontWeight: 700,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <UiIcon name="swords" size={14} />
          {isMobile ? "模拟约战" : "模拟收到好友切磋"}
        </button>
      </header>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1.35fr) minmax(300px, 0.9fr)",
          gap: 18,
          alignItems: "start",
        }}
      >
        {/* Left Column: Active Deck Showcase + Quick Modes */}
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {/* Active Deck Accent Showcase (handles empty deck list safely) */}
          {activeDeck && breakdown ? (
            <section
              style={{
                borderRadius: 22,
                padding: isMobile ? 18 : 22,
                background: `linear-gradient(135deg, ${activeDeck.accentHex}22 0%, #ffffff 55%, ${activeDeck.accentHex}14 100%)`,
                border: `1.5px solid ${activeDeck.accentHex}44`,
                boxShadow: "0 12px 30px rgba(27,42,74,0.06)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginBottom: 14,
                }}
              >
                <div>
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 11.5,
                      fontWeight: 800,
                      color: activeDeck.accentHex,
                    }}
                  >
                    <span>当前主力出战卡组</span>
                    <span>·</span>
                    <span>{formatLabel(activeDeck.format)}</span>
                  </div>
                  <h2 style={{ margin: "4px 0 0", fontSize: isMobile ? 18 : 22, fontWeight: 900 }}>
                    {activeDeck.name}
                  </h2>
                </div>
                <button
                  type="button"
                  data-testid="home-switch-deck-btn"
                  onClick={() => setDeckPickerOpen(true)}
                  style={{
                    border: "1.5px solid var(--line)",
                    backgroundColor: "var(--surface)",
                    color: "var(--navy)",
                    borderRadius: 10,
                    padding: "7px 12px",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  切换卡组
                </button>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "1fr" : "210px 1fr",
                  gap: 16,
                  alignItems: "center",
                }}
              >
                <DeckFanCover
                  cards={breakdown.coverCards}
                  cardWidth={isMobile ? 76 : 84}
                  height={isMobile ? 128 : 138}
                  onCardClick={(card) => setZoomCard(card)}
                />

                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div
                    style={{
                      display: "flex",
                      gap: 10,
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: "var(--ink2)",
                    }}
                  >
                    <span>宝可梦 {breakdown.pokemon}</span>
                    <span>训练家 {breakdown.trainer}</span>
                    <span>能量 {breakdown.energy}</span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      height: 8,
                      borderRadius: 999,
                      overflow: "hidden",
                      backgroundColor: "var(--line)",
                    }}
                  >
                    <div
                      style={{
                        width: `${(breakdown.pokemon / 60) * 100}%`,
                        backgroundColor: "#e04f33",
                      }}
                    />
                    <div
                      style={{
                        width: `${(breakdown.trainer / 60) * 100}%`,
                        backgroundColor: "#2f80ed",
                      }}
                    />
                    <div
                      style={{
                        width: `${(breakdown.energy / 60) * 100}%`,
                        backgroundColor: "#2ecc9a",
                      }}
                    />
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button
                      type="button"
                      data-testid="home-goto-play-btn"
                      onClick={() => openLobbyWithMode("online_matchmaking")}
                      style={{
                        flex: "1 1 130px",
                        border: "none",
                        borderRadius: 12,
                        padding: "11px 16px",
                        backgroundColor: "var(--yellow)",
                        color: "var(--navy)",
                        fontWeight: 900,
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      前往对战大厅
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDeckId(activeDeck.id);
                        setRoute("builder");
                      }}
                      style={{
                        flex: "1 1 110px",
                        border: "1.5px solid var(--line)",
                        borderRadius: 12,
                        padding: "11px 14px",
                        backgroundColor: "var(--surface)",
                        color: "var(--navy)",
                        fontWeight: 700,
                        fontSize: 13.5,
                        cursor: "pointer",
                      }}
                    >
                      编辑与起手试抽
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <section
              data-testid="home-empty-decks-card"
              style={{
                borderRadius: 22,
                padding: 22,
                backgroundColor: "var(--surface)",
                border: "1px solid var(--line)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>当前尚未配置出战卡组</h2>
              <p style={{ margin: 0, fontSize: 13, color: "var(--ink2)" }}>
                你可以一键恢复 4 套免费 60 张官方测试预组，或前往卡组中心新建卡组。
              </p>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  onClick={restoreStarterDecks}
                  style={{
                    border: "none",
                    borderRadius: 12,
                    padding: "10px 16px",
                    backgroundColor: "var(--yellow)",
                    color: "var(--navy)",
                    fontWeight: 900,
                    cursor: "pointer",
                  }}
                >
                  恢复默认预组
                </button>
                <button
                  type="button"
                  onClick={() => setRoute("decks")}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 12,
                    padding: "10px 16px",
                    backgroundColor: "var(--surface2)",
                    color: "var(--navy)",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  前往卡组中心
                </button>
              </div>
            </section>
          )}

          {/* 4 Quick Practice Modes */}
          <section>
            <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>
              四大练牌与切磋模式
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)",
                gap: 10,
              }}
            >
              {[
                {
                  mode: "online_matchmaking" as const,
                  label: "在线匹配",
                  desc: "公开实时切磋",
                  icon: "wifi" as const,
                  color: "#2f80ed",
                },
                {
                  mode: "solo_mirror" as const,
                  label: "双边试牌",
                  desc: "左手打右手精研思路",
                  icon: "swap" as const,
                  color: "#2ecc9a",
                },
                {
                  mode: "ai_practice" as const,
                  label: "AI 练习",
                  desc: "随时测试展开节奏",
                  icon: "bot" as const,
                  color: "#e6b422",
                },
                {
                  mode: "friend_room" as const,
                  label: "好友房",
                  desc: "6 位房号约战与观战",
                  icon: "users" as const,
                  color: "#9456b8",
                },
              ].map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  data-testid={`home-mode-${item.mode}`}
                  onClick={() => openLobbyWithMode(item.mode)}
                  style={{
                    textAlign: "left",
                    border: "1px solid var(--line)",
                    borderRadius: 16,
                    padding: 14,
                    backgroundColor: "var(--surface)",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <span
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      backgroundColor: `${item.color}1c`,
                      color: item.color,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <UiIcon name={item.icon} size={18} />
                  </span>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "var(--navy)" }}>
                    {item.label}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--ink2)", lineHeight: 1.35 }}>
                    {item.desc}
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Recent Replays */}
          <section
            style={{
              backgroundColor: "var(--surface)",
              borderRadius: 18,
              padding: 16,
              border: "1px solid var(--line)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 12,
              }}
            >
              <span style={{ fontSize: 14.5, fontWeight: 800 }}>近期练牌复盘</span>
              <button
                type="button"
                onClick={() => setRoute("profile")}
                style={{
                  border: "none",
                  background: "none",
                  color: "var(--blue)",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                全部战绩
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {history.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 12,
                    backgroundColor: "var(--surface2)",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {item.myDeckName} vs {item.opponentDeckName}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--ink2)", marginTop: 2 }}>
                      {modeLabel(item.mode)} · {item.dateLabel} · 奖赏 {item.prizeScore.A} :{" "}
                      {item.prizeScore.B}
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 800,
                      padding: "3px 9px",
                      borderRadius: 999,
                      backgroundColor: item.result === "win" ? "#e3f8ef" : "#fdecec",
                      color: item.result === "win" ? "var(--mint-d)" : "var(--coral-d)",
                      flexShrink: 0,
                    }}
                  >
                    {item.result === "win" ? "胜" : item.result === "loss" ? "负" : "平"}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Column: Dojo Practice Stats (Zero Rank/ELO) + Online Friends */}
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section
            data-testid="dojo-practice-stats"
            style={{
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 18,
              border: "1px solid var(--line)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 14,
              }}
            >
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink2)" }}>
                  纯粹练牌数据
                </div>
                <h2 style={{ margin: "2px 0 0", fontSize: 17, fontWeight: 900 }}>道馆练牌统计</h2>
              </div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "4px 9px",
                  borderRadius: 999,
                  backgroundColor: "var(--surface2)",
                  color: "var(--ink2)",
                }}
              >
                自由练习制
              </span>
            </div>

            <div
              style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}
            >
              <div style={{ backgroundColor: "var(--surface2)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontSize: 11.5, color: "var(--ink2)", fontWeight: 600 }}>
                  本周练牌场次
                </div>
                <div style={{ fontSize: 24, fontWeight: 900, marginTop: 4 }}>{totalMatches}</div>
              </div>
              <div style={{ backgroundColor: "var(--surface2)", borderRadius: 14, padding: 12 }}>
                <div style={{ fontSize: 11.5, color: "var(--ink2)", fontWeight: 600 }}>
                  测试胜率
                </div>
                <div
                  style={{ fontSize: 24, fontWeight: 900, marginTop: 4, color: "var(--mint-d)" }}
                >
                  {practiceWinRate}%
                </div>
              </div>
            </div>

            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 12,
                  fontWeight: 700,
                  marginBottom: 6,
                }}
              >
                <span>主力卡组熟练度</span>
                <span style={{ color: "var(--ink2)" }}>{activeDeck?.name ?? "未选择卡组"}</span>
              </div>
              <div
                style={{
                  height: 8,
                  borderRadius: 999,
                  backgroundColor: "var(--line)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${Math.max(35, practiceWinRate)}%`,
                    height: "100%",
                    backgroundColor: activeDeck?.accentHex ?? "#2F80ED",
                  }}
                />
              </div>
            </div>
          </section>

          <section
            style={{
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 18,
              border: "1px solid var(--line)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 12,
              }}
            >
              <span style={{ fontSize: 14.5, fontWeight: 800 }}>
                在线好友 ({onlineFriends.length})
              </span>
              <button
                type="button"
                onClick={() => setRoute("friends")}
                style={{
                  border: "none",
                  background: "none",
                  color: "var(--blue)",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                好友中心
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {onlineFriends.map((friend) => (
                <div
                  key={friend.trainerId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "8px 10px",
                    borderRadius: 12,
                    backgroundColor: "var(--surface2)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <TrainerAvatar
                      attribute={friend.avatar}
                      size={34}
                      activeTurn={friend.status === "online"}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>{friend.nickname}</div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "var(--ink2)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {friend.status === "in_match" ? "切磋进行中" : friend.favoriteDeckName}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!activeDeck}
                    onClick={() => {
                      if (!activeDeck) return;
                      const rival = decks.find((d) => d.name === friend.favoriteDeckName);
                      startMatch({
                        mode: "friend_room",
                        format: activeDeck.format,
                        deckAId: activeDeck.id,
                        ...(rival ? { deckBId: rival.id } : {}),
                        opponentName: friend.nickname,
                      });
                    }}
                    style={{
                      border: "none",
                      borderRadius: 9,
                      padding: "6px 10px",
                      backgroundColor: "var(--navy)",
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  >
                    约战
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Quick Deck Switch Modal */}
      {deckPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDeckPickerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15,25,45,0.52)",
            backdropFilter: "blur(6px)",
            zIndex: 70,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(94vw, 500px)",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 20,
              maxHeight: "80vh",
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 14,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>切换主力出战卡组</h3>
              <button
                type="button"
                onClick={() => setDeckPickerOpen(false)}
                style={{
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  color: "var(--ink2)",
                }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {decks.map((d) => {
                const selected = activeDeck?.id === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      updateProfile({ defaultDeckId: d.id });
                      setDeckPickerOpen(false);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "11px 14px",
                      borderRadius: 12,
                      border: selected ? `2px solid ${d.accentHex}` : "1px solid var(--line)",
                      backgroundColor: selected ? "var(--surface2)" : "var(--surface)",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--navy)" }}>
                        {d.name}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink2)" }}>
                        {formatLabel(d.format)}
                      </div>
                    </div>
                    {selected && <UiIcon name="check" size={18} color="var(--mint-d)" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
