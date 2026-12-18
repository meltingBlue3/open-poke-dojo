import { useEffect, useState, type ReactNode } from "react";
import { CardZoomModal, TrainerAvatar, UiIcon, type UiIconName } from "@open-poke-dojo/ui";
import { useDojoStore, type AppRoute } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { formatLabel, modeLabel } from "../utils/deckHelpers";

interface NavItem {
  id: AppRoute;
  label: string;
  icon: UiIconName;
  matches: AppRoute[];
}

const NAV_ITEMS: NavItem[] = [
  { id: "home", label: "主页", icon: "home", matches: ["home"] },
  { id: "play", label: "对战", icon: "swords", matches: ["play"] },
  { id: "decks", label: "卡组", icon: "cards", matches: ["decks", "builder", "gallery"] },
  { id: "friends", label: "好友", icon: "friends", matches: ["friends"] },
  { id: "profile", label: "我的", icon: "user", matches: ["profile"] },
];

export function AppShell({ children }: { children: ReactNode }) {
  const isMobile = useIsMobile();
  const route = useDojoStore((s) => s.route);
  const setRoute = useDojoStore((s) => s.setRoute);
  const account = useDojoStore((s) => s.account);
  const activeMatch = useDojoStore((s) => s.activeMatch);
  const pendingMatchRequest = useDojoStore((s) => s.pendingMatchRequest);
  const confirmReplaceMatch = useDojoStore((s) => s.confirmReplaceMatch);
  const cancelReplaceMatch = useDojoStore((s) => s.cancelReplaceMatch);
  const incomingInvite = useDojoStore((s) => s.incomingInvite);
  const dismissInvite = useDojoStore((s) => s.dismissInvite);
  const startMatch = useDojoStore((s) => s.startMatch);
  const serverOnline = useDojoStore((s) => s.serverOnline);
  const authToken = useDojoStore((s) => s.authToken);
  const joinFriendRoom = useDojoStore((s) => s.joinFriendRoom);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const zoomCard = useDojoStore((s) => s.zoomCard);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const toastMessage = useDojoStore((s) => s.toastMessage);
  const clearToast = useDojoStore((s) => s.clearToast);
  const showToast = useDojoStore((s) => s.showToast);
  const decks = useDojoStore((s) => s.decks);

  const [pillExpanded, setPillExpanded] = useState(false);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => clearToast(), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage, clearToast]);

  const hideShellChrome =
    route === "login" ||
    route === "onboard" ||
    route === "prematch" ||
    route === "battle" ||
    route === "result";

  const showFloatingMatchPill =
    !hideShellChrome &&
    activeMatch !== null &&
    !activeMatch.ended &&
    activeMatch.concededBy === null;

  const handleAcceptInvite = () => {
    if (!incomingInvite) return;
    const defaultDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0];
    if (!defaultDeck) {
      showToast("请先在卡组中心创建或恢复一套 60 张卡组");
      return;
    }
    if (serverOnline && authToken && /^\d{3}-\d{3}$/.test(incomingInvite.roomCode)) {
      openLobbyWithMode("friend_room");
      void joinFriendRoom(incomingInvite.roomCode, defaultDeck.id);
      return;
    }
    const rivalDeck = decks.find((d) => d.name === incomingInvite.deckName);
    startMatch({
      mode: "friend_room",
      format: incomingInvite.format,
      deckAId: defaultDeck.id,
      ...(rivalDeck ? { deckBId: rivalDeck.id } : {}),
      opponentName: incomingInvite.fromNickname,
    });
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        width: "100%",
        backgroundColor: "var(--bg)",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
      }}
    >
      {/* Desktop Left 80px Icon Rail */}
      {!hideShellChrome && !isMobile && (
        <aside
          aria-label="主导航"
          style={{
            width: 80,
            flexShrink: 0,
            backgroundColor: "var(--surface)",
            borderRight: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "18px 0 20px",
            position: "sticky",
            top: 0,
            height: "100vh",
            zIndex: 30,
          }}
        >
          {/* Brand Emblem */}
          <button
            type="button"
            onClick={() => setRoute("home")}
            aria-label="Open Poké Dojo 主页"
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              border: "none",
              background: "linear-gradient(135deg, var(--navy) 0%, #2d5aa8 100%)",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              marginBottom: 24,
              boxShadow: "0 6px 14px rgba(27,42,74,0.2)",
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" fill="none" stroke="#ffc93c" strokeWidth="2.1" />
              <path d="M2.8 12H21.2" stroke="#ffc93c" strokeWidth="2.1" />
              <circle cx="12" cy="12" r="3" fill="#ffffff" stroke="#ffc93c" strokeWidth="1.8" />
            </svg>
          </button>

          <nav
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              width: "100%",
              alignItems: "center",
            }}
          >
            {NAV_ITEMS.map((item) => {
              const active = item.matches.includes(route);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`nav-${item.id}`}
                  onClick={() => setRoute(item.id)}
                  style={{
                    width: 58,
                    padding: "9px 0",
                    borderRadius: 14,
                    border: "none",
                    backgroundColor: active ? "var(--navy)" : "transparent",
                    color: active ? "#ffffff" : "var(--ink2)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                    cursor: "pointer",
                    transition: "background-color 0.18s ease, color 0.18s ease",
                  }}
                >
                  <UiIcon name={item.icon} size={20} />
                  <span style={{ fontSize: 11, fontWeight: active ? 700 : 600 }}>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div style={{ marginTop: "auto" }}>
            <button
              type="button"
              onClick={() => setRoute("profile")}
              aria-label="训练家资料"
              style={{ border: "none", background: "none", padding: 0, cursor: "pointer" }}
            >
              <TrainerAvatar attribute={account.avatar} size={40} />
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          paddingBottom: !hideShellChrome && isMobile ? 68 : 0,
        }}
      >
        {children}
      </main>

      {/* Mobile Bottom 5-Tab Bar */}
      {!hideShellChrome && isMobile && (
        <nav
          aria-label="底部导航"
          style={{
            position: "fixed",
            left: 0,
            right: 0,
            bottom: 0,
            height: 62,
            backgroundColor: "rgba(255,255,255,0.96)",
            backdropFilter: "blur(12px)",
            borderTop: "1px solid var(--line)",
            display: "grid",
            gridTemplateColumns: "repeat(5, 1fr)",
            zIndex: 40,
            paddingBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          {NAV_ITEMS.map((item) => {
            const active = item.matches.includes(route);
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                onClick={() => setRoute(item.id)}
                style={{
                  border: "none",
                  background: "none",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 2,
                  color: active ? "var(--navy)" : "var(--ink3)",
                  cursor: "pointer",
                  fontWeight: active ? 700 : 500,
                }}
              >
                <span
                  style={{
                    width: 34,
                    height: 24,
                    borderRadius: 999,
                    backgroundColor: active ? "var(--navy)" : "transparent",
                    color: active ? "#ffffff" : "inherit",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <UiIcon name={item.icon} size={17} />
                </span>
                <span style={{ fontSize: 10.5 }}>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Global Collapsible Active Match Floating Pill */}
      {showFloatingMatchPill && activeMatch && (
        <div
          data-testid="active-match-pill"
          style={{
            position: "fixed",
            right: 16,
            bottom: isMobile ? 76 : 20,
            zIndex: 45,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 8,
          }}
        >
          {pillExpanded && (
            <div
              style={{
                width: 246,
                backgroundColor: "var(--navy)",
                color: "#ffffff",
                borderRadius: 16,
                padding: 14,
                boxShadow: "0 16px 36px rgba(27,42,74,0.34)",
                border: "1px solid rgba(255,255,255,0.14)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 12,
                  opacity: 0.85,
                }}
              >
                <span>{modeLabel(activeMatch.mode)}</span>
                <span>回合 {Math.max(1, activeMatch.envelope.view.turn)}</span>
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>
                {activeMatch.seatAName} vs {activeMatch.seatBName}
              </div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,0.72)", marginTop: 2 }}>
                {activeMatch.deckAName}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPillExpanded(false);
                  setRoute(activeMatch.envelope.view.turn > 0 ? "battle" : "prematch");
                }}
                style={{
                  marginTop: 10,
                  width: "100%",
                  border: "none",
                  borderRadius: 10,
                  padding: "8px 12px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                返回对局
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setPillExpanded((v) => !v)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              border: "1px solid rgba(255,255,255,0.18)",
              backgroundColor: "var(--navy)",
              color: "#ffffff",
              borderRadius: 999,
              padding: "9px 14px",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 10px 24px rgba(27,42,74,0.3)",
            }}
          >
            <span
              className="opd-active-turn-ring"
              style={{
                width: 8,
                height: 8,
                borderRadius: "9999px",
                backgroundColor: "var(--mint)",
              }}
            />
            <span>对局中</span>
            <UiIcon name={pillExpanded ? "chevron-down" : "chevron-up"} size={15} />
          </button>
        </div>
      )}

      {/* Global Incoming Duel Invite Overlay */}
      {incomingInvite && (
        <div
          data-testid="duel-invite-banner"
          style={{
            position: "fixed",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(92vw, 440px)",
            backgroundColor: "var(--navy)",
            color: "#ffffff",
            borderRadius: 16,
            padding: 14,
            zIndex: 80,
            boxShadow: "0 20px 44px rgba(15,25,45,0.38)",
            border: "1px solid rgba(255,255,255,0.16)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <TrainerAvatar attribute={incomingInvite.avatar} size={42} activeTurn />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>
                {incomingInvite.fromNickname} 发起好友切磋
              </div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", marginTop: 2 }}>
                {formatLabel(incomingInvite.format)} · {incomingInvite.deckName} · 房号{" "}
                {incomingInvite.roomCode}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button
              type="button"
              onClick={handleAcceptInvite}
              style={{
                flex: 1,
                border: "none",
                borderRadius: 10,
                padding: "8px 12px",
                backgroundColor: "var(--yellow)",
                color: "var(--navy)",
                fontWeight: 800,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              接受切磋
            </button>
            <button
              type="button"
              onClick={dismissInvite}
              style={{
                border: "1px solid rgba(255,255,255,0.24)",
                borderRadius: 10,
                padding: "8px 14px",
                backgroundColor: "transparent",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              拒绝
            </button>
          </div>
        </div>
      )}

      {/* Global Toast */}
      {toastMessage && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: incomingInvite ? 128 : 16,
            left: "50%",
            transform: "translateX(-50%)",
            backgroundColor: "var(--navy)",
            color: "#ffffff",
            padding: "9px 16px",
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 600,
            zIndex: 90,
            boxShadow: "0 10px 26px rgba(27,42,74,0.26)",
            whiteSpace: "nowrap",
          }}
        >
          {toastMessage}
        </div>
      )}

      {/* Active Match Replacement Guard Modal */}
      {pendingMatchRequest && activeMatch && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="replace-match-guard-modal"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 95,
            backgroundColor: "rgba(15, 25, 45, 0.68)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            style={{
              width: "min(92vw, 420px)",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 22,
              boxShadow: "0 20px 50px rgba(15, 25, 45, 0.35)",
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: "var(--navy)" }}>
              当前已有进行中的对局
            </h3>
            <p
              style={{ margin: "8px 0 18px", fontSize: 13, color: "var(--ink2)", lineHeight: 1.55 }}
            >
              你正在进行「{modeLabel(activeMatch.mode)} · {activeMatch.deckAName} vs{" "}
              {activeMatch.deckBName}」（第 {Math.max(1, activeMatch.envelope.view.turn)}{" "}
              回合）。开启新对局将放弃当前进度。
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                data-testid="guard-return-match-btn"
                onClick={() => {
                  cancelReplaceMatch();
                  setRoute(activeMatch.envelope.view.turn > 0 ? "battle" : "prematch");
                }}
                style={{
                  border: "none",
                  borderRadius: 12,
                  padding: "10px 16px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                返回当前对局
              </button>
              <button
                type="button"
                data-testid="guard-confirm-replace-btn"
                onClick={confirmReplaceMatch}
                style={{
                  border: "1px solid var(--coral)",
                  borderRadius: 12,
                  padding: "10px 16px",
                  backgroundColor: "#fff1f2",
                  color: "var(--coral-d)",
                  fontWeight: 800,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                放弃旧局并开启新对局
              </button>
              <button
                type="button"
                onClick={cancelReplaceMatch}
                style={{
                  border: "none",
                  background: "none",
                  color: "var(--ink2)",
                  fontSize: 12.5,
                  fontWeight: 700,
                  padding: "4px 0",
                  cursor: "pointer",
                }}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global 3D Card Zoom Modal */}
      <CardZoomModal card={zoomCard} onClose={() => setZoomCard(null)} />
    </div>
  );
}
