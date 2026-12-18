import { useEffect, useRef, useState } from "react";
import type { Format } from "@open-poke-dojo/cards";
import type { MatchMode } from "@open-poke-dojo/protocol";
import type { Difficulty } from "@open-poke-dojo/simulator";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore, type UserDeck } from "../services/dojoStore";
import { useDecksQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { checkDeckLegality, formatLabel, getDeckBreakdown } from "../utils/deckHelpers";
import { DeckFanCover } from "../components/DeckFanCover";

const MODE_TABS: { id: MatchMode; label: string; desc: string }[] = [
  { id: "online_matchmaking", label: "在线匹配", desc: "公开实时切磋，纯粹自由练习" },
  { id: "solo_mirror", label: "双边试牌", desc: "单人操控 A / B 双方深度测牌" },
  { id: "ai_practice", label: "AI 练习", desc: "本地 AI 陪练测试卡组展开" },
  { id: "friend_room", label: "好友房", desc: "6 位房号约战与好友观战" },
];

export function PlayLobbyScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const mode = useDojoStore((s) => s.lobbyMode);
  const setMode = useDojoStore((s) => s.setLobbyMode);
  const serverOnline = useDojoStore((s) => s.serverOnline);
  const authToken = useDojoStore((s) => s.authToken);
  const activeRoom = useDojoStore((s) => s.activeRoom);
  const matchmakingActive = useDojoStore((s) => s.matchmakingActive);
  const restoreStarterDecks = useDojoStore((s) => s.restoreStarterDecks);
  const startMatch = useDojoStore((s) => s.startMatch);
  const joinMatchmaking = useDojoStore((s) => s.joinMatchmaking);
  const leaveMatchmaking = useDojoStore((s) => s.leaveMatchmaking);
  const createFriendRoom = useDojoStore((s) => s.createFriendRoom);
  const joinFriendRoom = useDojoStore((s) => s.joinFriendRoom);
  const leaveFriendRoom = useDojoStore((s) => s.leaveFriendRoom);
  const setFriendRoomReady = useDojoStore((s) => s.setFriendRoomReady);
  const spectateFriendRoom = useDojoStore((s) => s.spectateFriendRoom);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const showToast = useDojoStore((s) => s.showToast);
  const matchError = useDojoStore((s) => s.matchError);
  const { data: decks } = useDecksQuery();

  const [format, setFormat] = useState<Format>("standard");
  const [deckAId, setDeckAId] = useState<string>(account.defaultDeckId || decks[0]?.id || "");
  const [deckBId, setDeckBId] = useState<string>(decks[1]?.id ?? decks[0]?.id ?? "");
  const [soloPreviewSlot, setSoloPreviewSlot] = useState<"A" | "B">("A");
  const [aiDifficulty, setAiDifficulty] = useState<Difficulty>("tactical");
  const [roomCode, setRoomCode] = useState<string>("482-915");
  const [joinCode, setJoinCode] = useState<string>("");
  const [allowSpectators, setAllowSpectators] = useState<boolean>(account.settings.allowSpectate);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [matchingSec, setMatchingSec] = useState<number | null>(null);

  const isOnlineAuthed = Boolean(serverOnline && authToken);

  const touchStart = useRef<{ x: number; y: number; ignored: boolean } | null>(null);

  const deckA = decks.find((d) => d.id === deckAId) ?? decks[0] ?? null;
  const deckB = decks.find((d) => d.id === deckBId) ?? decks[0] ?? null;
  const inspectedDeck: UserDeck | null =
    mode === "solo_mirror" && soloPreviewSlot === "B" ? deckB : deckA;

  const legalityA = deckA ? checkDeckLegality(deckA.cards, format) : null;
  const legalityB = deckB ? checkDeckLegality(deckB.cards, format) : null;
  const inspectedLegality =
    mode === "solo_mirror" && soloPreviewSlot === "B" ? legalityB : legalityA;
  const inspectedBreakdown = inspectedDeck ? getDeckBreakdown(inspectedDeck.cards) : null;

  const canLaunch = Boolean(
    deckA &&
    legalityA?.legal &&
    (mode === "solo_mirror" || mode === "ai_practice" ? Boolean(deckB && legalityB?.legal) : true),
  );

  const radarOpen = matchingSec !== null || matchmakingActive;

  useEffect(() => {
    if (!radarOpen) return;
    setMatchingSec((prev) => (prev === null ? 0 : prev));
    const timer = window.setInterval(() => {
      setMatchingSec((s) => (s === null ? 1 : s + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [radarOpen]);

  useEffect(() => {
    if (!matchmakingActive && isOnlineAuthed) {
      setMatchingSec(null);
    }
  }, [matchmakingActive, isOnlineAuthed]);

  if (!deckA || !deckB || !inspectedDeck || !inspectedLegality || !inspectedBreakdown) {
    return (
      <div style={{ padding: 32, textAlign: "center" }}>
        <h2>暂无可用卡组</h2>
        <button
          type="button"
          onClick={restoreStarterDecks}
          style={{
            border: "none",
            borderRadius: 12,
            padding: "10px 18px",
            backgroundColor: "var(--yellow)",
            color: "var(--navy)",
            fontWeight: 900,
            cursor: "pointer",
          }}
        >
          恢复默认 60 张预组
        </button>
      </div>
    );
  }

  const handleLaunch = () => {
    if (!canLaunch) return;
    if (mode === "online_matchmaking") {
      if (isOnlineAuthed) {
        void joinMatchmaking(deckA.id, format);
      } else {
        setMatchingSec(0);
      }
      return;
    }
    if (mode === "friend_room" && isOnlineAuthed) {
      if (!activeRoom) {
        void createFriendRoom(deckA.id, format, allowSpectators);
      } else {
        const isMeReady = activeRoom.ready.includes(account.trainerId);
        setFriendRoomReady(activeRoom.roomCode, !isMeReady);
      }
      return;
    }
    startMatch({
      mode,
      format,
      deckAId: deckA.id,
      deckBId: deckB.id,
      aiDifficulty,
    });
  };

  const renderFriendRoomControls = () => {
    if (isOnlineAuthed && activeRoom) {
      const isMeReady = activeRoom.ready.includes(account.trainerId);
      const hostReady = activeRoom.ready.includes(activeRoom.host);
      const guestReady = Boolean(activeRoom.guest && activeRoom.ready.includes(activeRoom.guest));
      return (
        <div
          data-testid="active-friend-room-card"
          style={{
            backgroundColor: "var(--surface2)",
            borderRadius: 14,
            padding: 12,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            border: "1.5px solid var(--blue)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--navy)" }}>
              好友房已就绪 · {formatLabel(activeRoom.format)}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: 999,
                backgroundColor: activeRoom.spectators ? "#e6f8f1" : "var(--surface)",
                color: activeRoom.spectators ? "var(--mint-d)" : "var(--ink2)",
              }}
            >
              {activeRoom.spectators ? "允许观战" : "禁止观战"}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: "var(--surface)",
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--line)",
            }}
          >
            <span
              data-testid="friend-room-code"
              style={{ fontSize: 20, fontWeight: 900, letterSpacing: "0.08em" }}
            >
              {activeRoom.roomCode}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(activeRoom.roomCode).catch(() => undefined);
                showToast(`已复制房号 ${activeRoom.roomCode}`);
              }}
              style={{
                border: "none",
                background: "none",
                color: "var(--blue)",
                fontWeight: 700,
                fontSize: 12,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <UiIcon name="copy" size={14} /> 复制
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div
              style={{
                backgroundColor: "var(--surface)",
                borderRadius: 10,
                padding: "8px 10px",
                border: hostReady ? "1.5px solid var(--mint)" : "1px solid var(--line)",
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ink2)" }}>
                房主 (Seat A)
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 2 }}>{activeRoom.host}</div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  marginTop: 2,
                  color: hostReady ? "var(--mint-d)" : "var(--ink3)",
                }}
              >
                {hostReady ? "已准备" : "未准备"}
              </div>
            </div>
            <div
              style={{
                backgroundColor: "var(--surface)",
                borderRadius: 10,
                padding: "8px 10px",
                border: guestReady ? "1.5px solid var(--mint)" : "1px solid var(--line)",
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ink2)" }}>
                客座 (Seat B)
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 2 }}>
                {activeRoom.guest ?? "等待加入..."}
              </div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  marginTop: 2,
                  color: guestReady ? "var(--mint-d)" : "var(--ink3)",
                }}
              >
                {activeRoom.guest ? (guestReady ? "已准备" : "未准备") : "空位"}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              data-testid="room-ready-btn"
              onClick={() => setFriendRoomReady(activeRoom.roomCode, !isMeReady)}
              style={{
                flex: 1,
                border: "none",
                borderRadius: 10,
                padding: "9px 12px",
                backgroundColor: isMeReady ? "var(--mint)" : "var(--yellow)",
                color: "var(--navy)",
                fontSize: 13,
                fontWeight: 900,
                cursor: "pointer",
              }}
            >
              {isMeReady ? "取消准备" : "准备开局"}
            </button>
            <button
              type="button"
              data-testid="room-leave-btn"
              onClick={() => leaveFriendRoom(activeRoom.roomCode)}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "9px 12px",
                backgroundColor: "var(--surface)",
                color: "var(--coral-d)",
                fontSize: 12.5,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              离开房间
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        style={{
          backgroundColor: "var(--surface2)",
          borderRadius: 14,
          padding: 12,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 12.5, fontWeight: 800 }}>
            {isOnlineAuthed ? "创建或加入实时好友房" : "我的好友房号（离线模式）"}
          </span>
          {!isOnlineAuthed && (
            <button
              type="button"
              onClick={() => {
                const next = `${Math.floor(100 + Math.random() * 900)}-${Math.floor(100 + Math.random() * 900)}`;
                setRoomCode(next);
              }}
              style={{
                border: "none",
                background: "none",
                color: "var(--blue)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              刷新房号
            </button>
          )}
        </div>

        {!isOnlineAuthed && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: "var(--surface)",
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--line)",
            }}
          >
            <span
              data-testid="friend-room-code"
              style={{ fontSize: 18, fontWeight: 900, letterSpacing: "0.08em" }}
            >
              {roomCode}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(roomCode).catch(() => undefined);
                showToast(`已复制房号 ${roomCode}`);
              }}
              style={{
                border: "none",
                background: "none",
                color: "var(--blue)",
                fontWeight: 700,
                fontSize: 12,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <UiIcon name="copy" size={14} /> 复制
            </button>
          </div>
        )}

        <label
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 12.5,
            fontWeight: 700,
            color: "var(--ink2)",
            cursor: "pointer",
          }}
        >
          <span>允许公开观战</span>
          <input
            type="checkbox"
            data-testid="room-spectators-checkbox"
            checked={allowSpectators}
            onChange={(e) => setAllowSpectators(e.target.checked)}
            style={{ width: 16, height: 16, accentColor: "var(--navy)" }}
          />
        </label>

        {isOnlineAuthed && (
          <button
            type="button"
            data-testid="create-room-btn"
            disabled={!canLaunch}
            onClick={() => void createFriendRoom(deckA.id, format, allowSpectators)}
            style={{
              width: "100%",
              border: "none",
              borderRadius: 10,
              padding: "9px 12px",
              backgroundColor: canLaunch ? "var(--yellow)" : "var(--line)",
              color: canLaunch ? "var(--navy)" : "var(--ink3)",
              fontSize: 13,
              fontWeight: 900,
              cursor: canLaunch ? "pointer" : "not-allowed",
            }}
          >
            创建 6 位房号好友房
          </button>
        )}

        <div style={{ display: "flex", gap: 6 }}>
          <input
            type="text"
            data-testid="join-room-code-input"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="输入 6 位房号（如 482-915）"
            style={{
              flex: 1,
              minWidth: 0,
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "7px 10px",
              fontSize: 12.5,
              backgroundColor: "var(--surface)",
            }}
          />
          <button
            type="button"
            data-testid="join-room-btn"
            disabled={!canLaunch || !joinCode.trim()}
            onClick={() => {
              if (isOnlineAuthed) {
                void joinFriendRoom(joinCode, deckA.id);
              } else {
                handleLaunch();
              }
            }}
            style={{
              border: "none",
              borderRadius: 9,
              padding: "7px 12px",
              backgroundColor: canLaunch && joinCode.trim() ? "var(--navy)" : "var(--line)",
              color: canLaunch && joinCode.trim() ? "#ffffff" : "var(--ink3)",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: canLaunch && joinCode.trim() ? "pointer" : "not-allowed",
            }}
          >
            加入
          </button>
          <button
            type="button"
            data-testid="spectate-room-btn"
            disabled={!isOnlineAuthed || !joinCode.trim()}
            onClick={() => void spectateFriendRoom(joinCode)}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "7px 10px",
              backgroundColor: isOnlineAuthed && joinCode.trim() ? "var(--surface)" : "var(--line)",
              color: isOnlineAuthed && joinCode.trim() ? "var(--navy)" : "var(--ink3)",
              fontSize: 12.5,
              fontWeight: 800,
              cursor: isOnlineAuthed && joinCode.trim() ? "pointer" : "not-allowed",
            }}
          >
            观战
          </button>
        </div>
        {matchError && isMobile && !mobileDrawerOpen && (
          <div style={{ fontSize: 12, color: "var(--coral-d)", fontWeight: 700 }}>{matchError}</div>
        )}
      </div>
    );
  };

  const handleSelectDeckCard = (deck: UserDeck) => {
    if (mode === "solo_mirror" && soloPreviewSlot === "B") {
      setDeckBId(deck.id);
    } else {
      setDeckAId(deck.id);
    }
    if (isMobile) {
      setMobileDrawerOpen(true);
    }
  };

  const renderDetailPanelContent = () => (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* Panel Header */}
      <div
        style={{
          padding: "16px 16px 12px",
          borderBottom: "1px solid var(--line)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink2)" }}>
            {mode === "solo_mirror"
              ? `当前预览：${soloPreviewSlot === "A" ? "我方 A" : "对手 B"}`
              : "当前选定卡组"}
          </div>
          <div
            style={{
              fontSize: 16,
              fontWeight: 900,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {inspectedDeck.name}
          </div>
        </div>
        <button
          type="button"
          onClick={() => (isMobile ? setMobileDrawerOpen(false) : setPanelCollapsed(true))}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 9,
            padding: "6px 10px",
            backgroundColor: "var(--surface2)",
            color: "var(--navy)",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            flexShrink: 0,
          }}
        >
          {isMobile ? (
            <UiIcon name="close" size={14} />
          ) : (
            <>
              收起 <UiIcon name="chevron-right" size={14} />
            </>
          )}
        </button>
      </div>

      {/* Scrollable Deck Detail & Mode Controls */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        {/* Validation Status Banner */}
        <div
          data-testid="deck-validation-banner"
          style={{
            padding: "10px 12px",
            borderRadius: 12,
            backgroundColor: inspectedLegality.legal ? "#e6f8f1" : "#fff1f2",
            border: `1px solid ${inspectedLegality.legal ? "#a7f3d0" : "#fecdd3"}`,
            color: inspectedLegality.legal ? "var(--mint-d)" : "var(--coral-d)",
            fontSize: 12.5,
            fontWeight: 700,
          }}
        >
          {inspectedLegality.legal ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <UiIcon name="check" size={15} />
              已通过 {formatLabel(format)} 60 张合法性校验
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <UiIcon name="lock" size={15} />
                当前赛制锁定出战
              </div>
              {inspectedLegality.reasons.map((r) => (
                <div key={r} style={{ fontSize: 11.5, fontWeight: 600 }}>
                  • {r}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Mode-specific Controls */}
        {mode === "solo_mirror" && (
          <div
            style={{
              backgroundColor: "var(--surface2)",
              borderRadius: 14,
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 12.5, fontWeight: 800 }}>双边 A / B 卡组配置</span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  data-testid="solo-swap-btn"
                  onClick={() => {
                    setDeckAId(deckBId);
                    setDeckBId(deckAId);
                  }}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 8,
                    padding: "4px 8px",
                    backgroundColor: "var(--surface)",
                    color: "var(--navy)",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  ⇄ 互换
                </button>
                <button
                  type="button"
                  onClick={() => setDeckBId(deckAId)}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 8,
                    padding: "4px 8px",
                    backgroundColor: "var(--surface)",
                    color: "var(--navy)",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  内战镜像
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["A", "B"] as const).map((slot) => {
                const slotDeck = slot === "A" ? deckA : deckB;
                const active = soloPreviewSlot === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setSoloPreviewSlot(slot)}
                    style={{
                      textAlign: "left",
                      border: active ? "2px solid var(--blue)" : "1px solid var(--line)",
                      borderRadius: 10,
                      padding: "8px 10px",
                      backgroundColor: "var(--surface)",
                      cursor: "pointer",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: active ? "var(--blue)" : "var(--ink2)",
                      }}
                    >
                      {slot === "A" ? "我方 A" : "对手 B"}
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 800,
                        marginTop: 2,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {slotDeck.name}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {mode === "ai_practice" && (
          <div
            style={{
              backgroundColor: "var(--surface2)",
              borderRadius: 14,
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 800 }}>AI 对手与难度</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(
                [
                  { id: "beginner", label: "入门 AI", sub: "基础节奏练习" },
                  { id: "tactical", label: "战术 AI", sub: "优先展开与进化" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`ai-diff-${opt.id}`}
                  onClick={() => setAiDifficulty(opt.id)}
                  style={{
                    border:
                      aiDifficulty === opt.id ? "2px solid var(--navy)" : "1px solid var(--line)",
                    borderRadius: 10,
                    padding: "8px 10px",
                    backgroundColor: "var(--surface)",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 800 }}>{opt.label}</div>
                  <div style={{ fontSize: 11, color: "var(--ink2)" }}>{opt.sub}</div>
                </button>
              ))}
            </div>
            <label
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: "var(--ink2)",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              AI 使用卡组
              <select
                value={deckBId}
                onChange={(e) => setDeckBId(e.target.value)}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 9,
                  padding: "7px 10px",
                  backgroundColor: "var(--surface)",
                  color: "var(--navy)",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}（{formatLabel(d.format)}）
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {mode === "friend_room" && renderFriendRoomControls()}

        {/* Ratio Bar & Grouped Card Thumbnails */}
        <div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--ink2)",
              marginBottom: 6,
            }}
          >
            <span>宝可梦 {inspectedBreakdown.pokemon}</span>
            <span>训练家 {inspectedBreakdown.trainer}</span>
            <span>能量 {inspectedBreakdown.energy}</span>
          </div>
          <div
            style={{
              display: "flex",
              height: 7,
              borderRadius: 999,
              overflow: "hidden",
              backgroundColor: "var(--line)",
            }}
          >
            <div
              style={{
                width: `${(inspectedBreakdown.pokemon / 60) * 100}%`,
                backgroundColor: "#e04f33",
              }}
            />
            <div
              style={{
                width: `${(inspectedBreakdown.trainer / 60) * 100}%`,
                backgroundColor: "#2f80ed",
              }}
            />
            <div
              style={{
                width: `${(inspectedBreakdown.energy / 60) * 100}%`,
                backgroundColor: "#2ecc9a",
              }}
            />
          </div>
        </div>

        {(
          [
            { title: "宝可梦", list: inspectedBreakdown.pokemonEntries },
            { title: "训练家", list: inspectedBreakdown.trainerEntries },
            { title: "能量", list: inspectedBreakdown.energyEntries },
          ] as const
        ).map((group) => (
          <div key={group.title}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--ink2)", marginBottom: 8 }}>
              {group.title} ({group.list.reduce((s, e) => s + e.count, 0)})
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
              {group.list.map(({ card, count }) => (
                <div key={card.printId} style={{ position: "relative" }}>
                  <CardFace
                    card={card}
                    width="100%"
                    density="micro"
                    onClick={() => setZoomCard(card)}
                  />
                  <span
                    style={{
                      position: "absolute",
                      right: 3,
                      bottom: 3,
                      backgroundColor: "rgba(27,42,74,0.88)",
                      color: "#ffffff",
                      fontSize: 10,
                      fontWeight: 800,
                      padding: "1px 5px",
                      borderRadius: 6,
                    }}
                  >
                    ×{count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Pinned Launch Bar */}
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
        <button
          type="button"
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
          {!canLaunch
            ? "当前赛制卡组不可出战"
            : mode === "online_matchmaking"
              ? "开始在线匹配"
              : mode === "solo_mirror"
                ? "开始双边试牌"
                : mode === "ai_practice"
                  ? "开始 AI 练习"
                  : "创建好友房并准备"}
        </button>
      </div>
    </div>
  );

  return (
    <div
      style={{
        display: "flex",
        minHeight: isMobile ? "calc(100vh - 68px)" : "100vh",
        width: "100%",
      }}
    >
      {/* Left Main Area */}
      <div style={{ flex: 1, minWidth: 0, padding: isMobile ? "14px 14px 20px" : "24px 28px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: isMobile ? 20 : 24, fontWeight: 900 }}>对战大厅</h1>
            <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--ink2)" }}>
              {MODE_TABS.find((m) => m.id === mode)?.desc}
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {/* Format Toggle */}
            <div
              role="group"
              aria-label="选择赛制"
              style={{
                display: "inline-flex",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--line)",
                borderRadius: 11,
                padding: 3,
              }}
            >
              {(["standard", "expanded"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  data-testid={`format-toggle-${fmt}`}
                  onClick={() => setFormat(fmt)}
                  style={{
                    border: "none",
                    borderRadius: 8,
                    padding: "6px 12px",
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: "pointer",
                    backgroundColor: format === fmt ? "var(--navy)" : "transparent",
                    color: format === fmt ? "#ffffff" : "var(--ink2)",
                  }}
                >
                  {formatLabel(fmt)}
                </button>
              ))}
            </div>

            {!isMobile && panelCollapsed && (
              <button
                type="button"
                onClick={() => setPanelCollapsed(false)}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "7px 12px",
                  backgroundColor: "var(--surface)",
                  color: "var(--navy)",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                展开详情
              </button>
            )}
          </div>
        </div>

        {/* 4 Mode Tabs */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
            gap: 8,
            marginBottom: 18,
          }}
        >
          {MODE_TABS.map((tab) => {
            const active = tab.id === mode;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`mode-tab-${tab.id}`}
                onClick={() => setMode(tab.id)}
                style={{
                  border: active ? "2px solid var(--navy)" : "1px solid var(--line)",
                  borderRadius: 14,
                  padding: "11px 12px",
                  backgroundColor: active ? "var(--navy)" : "var(--surface)",
                  color: active ? "#ffffff" : "var(--navy)",
                  fontWeight: 800,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Mobile inline Friend Room controls when drawer is closed (avoids duplicate testids) */}
        {isMobile && mode === "friend_room" && !mobileDrawerOpen && (
          <div style={{ marginBottom: 14 }}>{renderFriendRoomControls()}</div>
        )}

        {/* Deck Grid (3 cols when right panel open, 4 cols when collapsed on Web) */}
        <div
          data-testid="lobby-deck-grid"
          style={{
            display: "grid",
            gridTemplateColumns: isMobile
              ? "1fr"
              : panelCollapsed
                ? "repeat(4, minmax(0, 1fr))"
                : "repeat(3, minmax(0, 1fr))",
            gap: 14,
          }}
        >
          {decks.map((deck) => {
            const leg = checkDeckLegality(deck.cards, format);
            const info = getDeckBreakdown(deck.cards);
            const selectedA = deck.id === deckA.id;
            const selectedB = mode === "solo_mirror" && deck.id === deckB.id;
            const highlighted = selectedA || selectedB;

            return (
              <button
                key={deck.id}
                type="button"
                data-testid={`lobby-deck-${deck.id}`}
                data-deck-legal={leg.legal ? "true" : "false"}
                onClick={() => handleSelectDeckCard(deck)}
                style={{
                  textAlign: "left",
                  border: highlighted ? `2.5px solid ${deck.accentHex}` : "1px solid var(--line)",
                  borderRadius: 18,
                  padding: 14,
                  backgroundColor: "var(--surface)",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  position: "relative",
                  opacity: leg.legal ? 1 : 0.78,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                  }}
                >
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: "2px 8px",
                      borderRadius: 999,
                      backgroundColor: leg.legal ? "#e6f8f1" : "#fff1f2",
                      color: leg.legal ? "var(--mint-d)" : "var(--coral-d)",
                    }}
                  >
                    {leg.legal ? `${formatLabel(format)}可用` : "当前赛制锁定"}
                  </span>
                  <div style={{ display: "flex", gap: 4 }}>
                    {selectedA && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: "2px 6px",
                          borderRadius: 6,
                          backgroundColor: "var(--blue)",
                          color: "#ffffff",
                        }}
                      >
                        {mode === "solo_mirror" ? "A" : "已选"}
                      </span>
                    )}
                    {selectedB && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: "2px 6px",
                          borderRadius: 6,
                          backgroundColor: "var(--coral)",
                          color: "#ffffff",
                        }}
                      >
                        B
                      </span>
                    )}
                  </div>
                </div>

                <DeckFanCover cards={info.coverCards} cardWidth={62} height={102} />

                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: "var(--navy)" }}>
                    {deck.name}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--ink2)", marginTop: 3 }}>
                    {info.total}/60 张 · 宝 {info.pokemon} / 训 {info.trainer} / 能 {info.energy}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Desktop Right Independent Scrollable Deck Detail Panel */}
      {!isMobile && !panelCollapsed && (
        <aside
          data-testid="lobby-detail-panel"
          style={{
            width: 356,
            flexShrink: 0,
            backgroundColor: "var(--surface)",
            borderLeft: "1px solid var(--line)",
            height: "100vh",
            position: "sticky",
            top: 0,
          }}
        >
          {renderDetailPanelContent()}
        </aside>
      )}

      {/* Mobile 90%-width Right Slide-out Drawer (supports swipe-right close) */}
      {isMobile && mobileDrawerOpen && (
        <div
          data-testid="lobby-mobile-drawer-backdrop"
          onClick={() => setMobileDrawerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 60,
            backgroundColor: "rgba(15,25,45,0.48)",
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <div
            data-testid="lobby-mobile-drawer"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (!t) return;
              const targetEl = e.target as HTMLElement | null;
              const inCard = Boolean(targetEl?.closest("[data-card-print-id]"));
              touchStart.current = { x: t.clientX, y: t.clientY, ignored: inCard };
            }}
            onTouchCancel={() => {
              touchStart.current = null;
            }}
            onTouchEnd={(e) => {
              const start = touchStart.current;
              const end = e.changedTouches[0];
              if (start && end && !start.ignored) {
                const dx = end.clientX - start.x;
                const dy = end.clientY - start.y;
                const threshold = Math.round(72 / account.settings.dragSensitivity);
                if (dx > threshold && Math.abs(dx) > Math.abs(dy) * 1.4) {
                  setMobileDrawerOpen(false);
                }
              }
              touchStart.current = null;
            }}
            style={{
              width: "90%",
              maxWidth: 370,
              height: "100%",
              backgroundColor: "var(--surface)",
              boxShadow: "-12px 0 36px rgba(15,25,45,0.28)",
            }}
          >
            {renderDetailPanelContent()}
          </div>
        </div>
      )}

      {/* Online Matchmaking Radar Overlay */}
      {radarOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="matchmaking-radar-overlay"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            backgroundColor: "rgba(15,25,45,0.68)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 18,
          }}
        >
          <div
            style={{
              width: "min(92vw, 390px)",
              backgroundColor: "var(--surface)",
              borderRadius: 22,
              padding: 24,
              textAlign: "center",
            }}
          >
            <div
              className="opd-active-turn-ring"
              style={{
                width: 68,
                height: 68,
                borderRadius: "9999px",
                margin: "0 auto 14px",
                backgroundColor: "var(--navy)",
                color: "var(--yellow)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <UiIcon name="wifi" size={28} />
            </div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>正在匹配切磋对手...</h3>
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--ink2)" }}>
              {formatLabel(format)} · {deckA.name} · 已等待 {matchingSec ?? 0}s
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              <button
                type="button"
                data-testid="cancel-matchmaking-btn"
                onClick={() => {
                  setMatchingSec(null);
                  leaveMatchmaking();
                }}
                style={{
                  flex: 1,
                  border: "1.5px solid var(--line)",
                  borderRadius: 12,
                  padding: "10px 14px",
                  backgroundColor: "var(--surface)",
                  color: "var(--navy)",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                取消匹配
              </button>
              <button
                type="button"
                onClick={() => {
                  setMatchingSec(null);
                  leaveMatchmaking();
                  startMatch({
                    mode: "ai_practice",
                    format,
                    deckAId: deckA.id,
                    deckBId: deckB.id,
                    opponentName: "切磋训练家",
                    aiDifficulty: "tactical",
                  });
                }}
                style={{
                  flex: 1,
                  border: "none",
                  borderRadius: 12,
                  padding: "10px 14px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  cursor: "pointer",
                }}
              >
                立即开局（AI 对手）
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
