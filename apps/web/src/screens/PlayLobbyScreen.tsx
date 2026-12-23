import { FormatPicker } from "../components/FormatPicker";
import { CatalogRecovery } from "../components/CatalogRecovery";
import { useDrawerSwipe } from "../hooks/useDrawerSwipe";
import { useEffect, useState } from "react";
import type { Format } from "@open-poke-dojo/cards";
import type { MatchMode } from "@open-poke-dojo/protocol";
import type { Difficulty } from "@open-poke-dojo/simulator";
import { CardBackSvg, CardFace, UiIcon, EnergyIcon, resolveCardArtUrl } from "@open-poke-dojo/ui";
import { useDojoStore, type UserDeck } from "../services/dojoStore";
import { usePrintFaces, useDecksQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import {
  checkDeckForPlay,
  deckPrintIds,
  formatLabel,
  getDeckBreakdown,
} from "../utils/deckHelpers";
import { DeckFanCover } from "../components/DeckFanCover";
import { EmptyState } from "../components/EmptyState";
import { ImportDeckModal } from "../components/ImportDeckModal";
import { catalog } from "../services/catalog";

const MODE_TABS: { id: MatchMode; label: string; desc: string }[] = [
  { id: "online_matchmaking", label: "在线匹配", desc: "公开实时切磋，纯粹自由练习" },
  { id: "solo_mirror", label: "双边试牌", desc: "单人操控 A / B 双方深度测牌" },
  { id: "ai_practice", label: "AI 练习", desc: "与 AI 陪练测试卡组展开" },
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
  const createDeck = useDojoStore((s) => s.createDeck);
  const setEditingDeckId = useDojoStore((s) => s.setEditingDeckId);
  const setRoute = useDojoStore((s) => s.setRoute);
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

  const defaultDeck = decks.find((d) => d.id === account.defaultDeckId);
  const [selectedFormat, setFormat] = useState<Format>(() =>
    defaultDeck && catalog.formats.includes(defaultDeck.format)
      ? defaultDeck.format
      : catalog.formats[0]!,
  );
  const format = mode === "friend_room" && activeRoom ? activeRoom.format : selectedFormat;
  const matchingFormat = decks.filter((d) => d.format === format);
  // An account may have several decks in this format, but unrelated prints
  // never enter its selection request. The lookup service batches exact IDs.
  const profile = usePrintFaces(
    format,
    matchingFormat.flatMap((deck) => deckPrintIds(deck.cards)),
    matchingFormat.length > 0,
  );
  const profileReady = Boolean(profile.data);
  const [selectedA, setDeckAId] = useState<string>();
  const [selectedB, setDeckBId] = useState<string>();
  const [soloPreviewSlot, setSoloPreviewSlot] = useState<"A" | "B">("A");
  const [aiDifficulty, setAiDifficulty] = useState<Difficulty>("tactical");
  const [joinCode, setJoinCode] = useState<string>("");
  const [allowSpectators, setAllowSpectators] = useState<boolean>(account.settings.allowSpectate);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [matchingSec, setMatchingSec] = useState(0);

  const isOnlineAuthed = Boolean(serverOnline && authToken);

  const drawer = useDrawerSwipe(() => setMobileDrawerOpen(false), account.settings.dragSensitivity);
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useDojoStore.getState().zoomCard) setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [mobileDrawerOpen]);

  const legalDecks = matchingFormat.filter(
    (d) => profileReady && checkDeckForPlay(d, format).legal,
  );
  const isSingleLegalDeck = legalDecks.length === 1;

  const validSelectedA = selectedA && decks.some((d) => d.id === selectedA) ? selectedA : undefined;
  const validSelectedB = selectedB && decks.some((d) => d.id === selectedB) ? selectedB : undefined;

  const fallbackA =
    (defaultDeck && profileReady && checkDeckForPlay(defaultDeck, format).legal
      ? defaultDeck.id
      : undefined) ??
    legalDecks[0]?.id ??
    matchingFormat[0]?.id ??
    defaultDeck?.id ??
    decks[0]?.id;
  const deckAId = validSelectedA ?? fallbackA;
  const fallbackB =
    legalDecks.find((d) => d.id !== deckAId)?.id ??
    legalDecks[0]?.id ??
    matchingFormat.find((d) => d.id !== deckAId)?.id ??
    matchingFormat[0]?.id ??
    decks.find((d) => d.id !== deckAId)?.id ??
    decks[0]?.id;
  const deckBId = validSelectedB ?? fallbackB;
  const deckA = decks.find((d) => d.id === deckAId) ?? null;
  const deckB = decks.find((d) => d.id === deckBId) ?? null;
  const inspectedDeck: UserDeck | null =
    mode === "solo_mirror" && soloPreviewSlot === "B" ? deckB : deckA;

  const legalityA = deckA ? checkDeckForPlay(deckA, format) : null;
  const legalityB = deckB ? checkDeckForPlay(deckB, format) : null;
  const inspectedLegality =
    mode === "solo_mirror" && soloPreviewSlot === "B" ? legalityB : legalityA;
  const inspectedBreakdown = inspectedDeck
    ? getDeckBreakdown(inspectedDeck.cards, inspectedDeck.format)
    : null;

  const canLaunch = Boolean(
    isOnlineAuthed &&
    profileReady &&
    deckA &&
    legalityA?.legal &&
    (mode === "solo_mirror" || mode === "ai_practice" ? Boolean(deckB && legalityB?.legal) : true),
  );
  const isSingleDeckMirror = Boolean(
    isSingleLegalDeck &&
    deckA &&
    deckB &&
    deckA.id === deckB.id &&
    (mode === "solo_mirror" || mode === "ai_practice"),
  );

  useEffect(() => {
    if (!matchmakingActive) return;
    setMatchingSec(0);
    const timer = window.setInterval(() => setMatchingSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [matchmakingActive]);

  const handleLaunch = () => {
    if (!canLaunch || !deckA) return;
    if (mode === "online_matchmaking") {
      void joinMatchmaking(deckA.id, format);
      return;
    }
    if (mode === "friend_room") {
      if (!activeRoom) {
        void createFriendRoom(deckA.id, format, allowSpectators);
      } else {
        const isMeReady = activeRoom.ready.includes(account.trainerId);
        setFriendRoomReady(activeRoom.roomCode, !isMeReady);
      }
      return;
    }
    if (!deckB) return;
    startMatch({
      mode,
      format,
      deckAId: deckA.id,
      deckBId: deckB.id,
      aiDifficulty,
    });
  };

  const renderFriendRoomControls = () => {
    if (!isOnlineAuthed) return <p>请先连接对战服务器。</p>;
    if (activeRoom) {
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
              disabled={!isMeReady && !canLaunch}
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
        <span style={{ fontSize: 12.5, fontWeight: 800 }}>创建或加入实时好友房</span>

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

        <button
          type="button"
          data-testid="create-room-btn"
          disabled={!canLaunch}
          onClick={() => deckA && void createFriendRoom(deckA.id, format, allowSpectators)}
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

        <div style={{ display: "flex", gap: 6 }}>
          <input
            type="text"
            className="field-control field-control-compact"
            data-testid="join-room-code-input"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="输入 6 位房号（如 482-915）"
            style={{
              flex: 1,
              minWidth: 0,
              borderRadius: 9,
            }}
          />
          <button
            type="button"
            data-testid="join-room-btn"
            disabled={!canLaunch || !joinCode.trim()}
            onClick={() => deckA && void joinFriendRoom(joinCode, deckA.id, format)}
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
            disabled={!joinCode.trim()}
            onClick={() => void spectateFriendRoom(joinCode)}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "7px 10px",
              backgroundColor: joinCode.trim() ? "var(--surface)" : "var(--line)",
              color: joinCode.trim() ? "var(--navy)" : "var(--ink3)",
              fontSize: 12.5,
              fontWeight: 800,
              cursor: joinCode.trim() ? "pointer" : "not-allowed",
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

  const renderDetailPanelContent = () => {
    if (!inspectedDeck || !inspectedLegality || !inspectedBreakdown) {
      return (
        <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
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
                {mode === "friend_room" ? "好友房与公开观战" : "当前选定卡组"}
              </div>
              <div style={{ fontSize: 16, fontWeight: 900 }}>暂无可用卡组</div>
            </div>
          </div>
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
            {mode === "friend_room" ? (
              <>
                {renderFriendRoomControls()}
                <EmptyState
                  compact
                  icon="eye"
                  title="观战无需自备 60 张卡组"
                  description="输入 6 位房号即可实时观战；若需创建房间或参战，请先新建或导入卡组。"
                />
              </>
            ) : (
              <EmptyState
                compact
                icon="cards"
                title="尚未选择出战卡组"
                description="新建或导入一套 60 张合法卡组后，可在此查看卡表配比并开启对局。"
                actions={[
                  {
                    label: "新建卡组",
                    icon: "plus",
                    onClick: () => {
                      createDeck("新建测试卡组", format, []);
                      setRoute("builder");
                    },
                  },
                  {
                    label: "导入代码",
                    variant: "secondary",
                    icon: "import",
                    onClick: () => setImportOpen(true),
                  },
                ]}
              />
            )}
          </div>
        </div>
      );
    }

    if (inspectedDeck.format === format && !profileReady) {
      return (
        <section className="catalog-load-state" role={profile.isError ? "alert" : "status"}>
          {profile.isError ? (
            <>
              <CatalogRecovery error={profile.error} retry={() => void profile.refetch()} />
            </>
          ) : (
            "正在加载当前赛制…"
          )}
        </section>
      );
    }
    const canContinueDraft = !inspectedLegality.legal && inspectedBreakdown.total < 60;

    return (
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
          {isMobile && (
            <button
              type="button"
              aria-label="关闭卡组详情"
              onClick={() => setMobileDrawerOpen(false)}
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
              <UiIcon name="close" size={14} />
            </button>
          )}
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
          <div className="deck-preview">
            {inspectedDeck.format === format && inspectedBreakdown.coverCards.length > 0 ? (
              <CardFace
                card={inspectedBreakdown.coverCards[0]!}
                width={isMobile ? 58 : 74}
                onClick={() => setZoomCard(inspectedBreakdown.coverCards[0]!)}
              />
            ) : (
              <CardBackSvg backId={account.cosmetics.cardBackId} width={isMobile ? 58 : 74} />
            )}
            <div>
              <b>{inspectedDeck.name}</b>
              <div
                data-testid="deck-validation-banner"
                style={{
                  padding: "4px 8px",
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
                      {inspectedBreakdown.total < 60
                        ? `未满 60 张草稿（${inspectedBreakdown.total}/60）`
                        : "当前赛制锁定出战"}
                    </div>
                    {inspectedLegality.reasons.map((r) => (
                      <div key={r} style={{ fontSize: 11.5, fontWeight: 600 }}>
                        • {r}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
          {/* Mode-specific Controls */}
          {mode === "solo_mirror" && deckA && deckB && (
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
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 6,
                }}
              >
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 800 }}>双边 A / B 卡组配置</span>
                  {isSingleDeckMirror && (
                    <span
                      className="pill"
                      data-testid="lobby-mirror-badge"
                      style={{ background: "#e9f1ff", color: "var(--blue)", fontSize: 11 }}
                    >
                      镜像内战
                    </span>
                  )}
                </div>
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
                      data-testid={`solo-focus-${slot}`}
                      aria-pressed={active}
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
              <div
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 800 }}>AI 对手与难度</span>
                {isSingleDeckMirror && (
                  <span
                    className="pill"
                    data-testid="lobby-mirror-badge"
                    style={{ background: "#e9f1ff", color: "var(--blue)", fontSize: 11 }}
                  >
                    镜像内战
                  </span>
                )}
              </div>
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
                  className="field-control field-control-compact"
                  value={deckBId}
                  onChange={(e) => setDeckBId(e.target.value)}
                  style={{ borderRadius: 9, fontWeight: 600 }}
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
          {inspectedDeck.format === format ? (
            <>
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
                  <div
                    style={{ fontSize: 12, fontWeight: 800, color: "var(--ink2)", marginBottom: 8 }}
                  >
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
            </>
          ) : (
            <p style={{ color: "var(--ink2)", fontSize: 12 }}>
              切换至{formatLabel(inspectedDeck.format)}以查看对应的生效卡牌。
            </p>
          )}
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
            <div
              style={{ fontSize: 12, color: "var(--coral-d)", fontWeight: 700, marginBottom: 8 }}
            >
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
      </div>
    );
  };

  return (
    <div className={isMobile ? "mobile-play" : "w-play-wrap"}>
      <div className={isMobile ? "" : "w-play-left"}>
        <div className="mode-tabs">
          {MODE_TABS.map((tab, i) => (
            <button
              key={tab.id}
              title={tab.desc}
              data-testid={`mode-tab-${tab.id}`}
              className={mode === tab.id ? "mtab on" : "mtab"}
              onClick={() => {
                setMode(tab.id);
                setSoloPreviewSlot("A");
              }}
            >
              <UiIcon
                name={(["wifi", "swap", "bot", "users"] as const)[i]!}
                size={isMobile ? 17 : 20}
              />
              <b>{tab.label}</b>
            </button>
          ))}
        </div>
        <div className="format-row">
          <FormatPicker
            prefix="format-toggle"
            value={format}
            onChange={setFormat}
            disabled={Boolean(activeRoom && mode === "friend_room") || matchmakingActive}
          />
          <small style={{ color: "var(--ink2)", fontSize: 11 }}>
            {MODE_TABS.find((m) => m.id === mode)?.desc}
          </small>
        </div>
        {/* Mobile inline Friend Room controls when drawer is closed (avoids duplicate testids) */}
        {isMobile && mode === "friend_room" && !mobileDrawerOpen && (
          <div style={{ marginBottom: 14 }}>{renderFriendRoomControls()}</div>
        )}

        {decks.length === 0 ? (
          <EmptyState
            testId="lobby-empty-state"
            icon="swords"
            title="暂无可出战卡组"
            description={
              mode === "friend_room"
                ? "创建房间或参战需要一套 60 张卡组；输入 6 位房号可直接观战。"
                : "新建或导入一套 60 张合法卡组，即可开启对战练习。"
            }
            actions={[
              {
                label: "新建卡组",
                icon: "plus",
                testId: "lobby-empty-create-btn",
                onClick: () => {
                  createDeck("新建测试卡组", format, []);
                  setRoute("builder");
                },
              },
              {
                label: "导入代码",
                variant: "secondary",
                icon: "import",
                testId: "lobby-empty-import-btn",
                onClick: () => setImportOpen(true),
              },
            ]}
          />
        ) : (
          <div className="deck-grid" data-testid="lobby-deck-grid">
            {decks.map((deck) => {
              const leg = checkDeckForPlay(deck, format);
              const info = getDeckBreakdown(deck.cards, deck.format);
              const showFaces = deck.format === format && profileReady;
              const loading = deck.format === format && !profileReady;
              const selectedA = deck.id === deckA?.id;
              const selectedB = mode === "solo_mirror" && deck.id === deckB?.id;
              const highlighted = selectedA || selectedB;

              return (
                <button
                  key={deck.id}
                  type="button"
                  data-testid={`lobby-deck-${deck.id}`}
                  data-deck-legal={loading ? "loading" : leg.legal ? "true" : "false"}
                  onClick={() => handleSelectDeckCard(deck)}
                  className={`dcard ${highlighted ? (selectedA ? "on" : "on-b") : ""} ${leg.legal ? "" : "bad"}`}
                >
                  <div className="dc-art">
                    {!showFaces || info.coverCards.length === 0 ? (
                      <div
                        style={{
                          height: "100%",
                          display: "grid",
                          placeItems: "center",
                          opacity: 0.72,
                        }}
                      >
                        <CardBackSvg backId={account.cosmetics.cardBackId} width={60} />
                      </div>
                    ) : resolveCardArtUrl(info.coverCards[0]!.printId) ? (
                      <CardFace
                        card={info.coverCards[0]!}
                        width="100%"
                        density="medium"
                        style={{ height: "100%", aspectRatio: "auto" }}
                      />
                    ) : (
                      <DeckFanCover cards={info.coverCards} cardWidth={62} height={102} />
                    )}
                    <span className={leg.legal ? "pill pill-dark" : "pill pill-err"}>
                      {loading
                        ? "目录加载中"
                        : deck.format !== format
                          ? formatLabel(deck.format)
                          : leg.legal
                            ? `${info.total}/60`
                            : info.total < 60
                              ? `草稿 ${info.total}/60`
                              : "当前赛制锁定"}
                    </span>
                    {mode === "solo_mirror" && highlighted && (
                      <span className={`side-tag ${selectedB ? "b" : ""}`}>
                        {selectedA && selectedB ? "A/B" : selectedA ? "A" : "B"}
                      </span>
                    )}
                  </div>
                  <div className="dc-row">
                    <b>{deck.name}</b>
                    <EnergyIcon
                      code={
                        showFaces && info.total > 0 ? (info.coverCards[0]?.attribute ?? 11) : 11
                      }
                      size={19}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Right Independent Scrollable Deck Detail Panel */}
      {!isMobile && (
        <aside data-testid="lobby-detail-panel" className="w-play-right">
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
            backgroundColor: "rgba(15,25,45,var(--shade,.48))",
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <div
            data-testid="lobby-mobile-drawer"
            onClick={(e) => e.stopPropagation()}
            {...drawer}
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
      {matchmakingActive && (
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
              {formatLabel(format)} · {deckA?.name ?? "卡组"} · 已等待 {matchingSec}s
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              <button
                type="button"
                data-testid="cancel-matchmaking-btn"
                onClick={leaveMatchmaking}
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
                  leaveMatchmaking();
                  if (!deckA || !deckB) return;
                  startMatch({
                    mode: "ai_practice",
                    format,
                    deckAId: deckA.id,
                    deckBId: deckB.id,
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
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
