import { Emblem, MobileStatus } from "./Brand";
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

  const nav = (
    <nav aria-label="主导航" className={isMobile ? "m-tabbar" : "rail-nav"}>
      {NAV_ITEMS.map((item) => (
        <button
          key={item.id}
          className={`${isMobile ? "m-tbtn" : "rail-btn"} ${item.matches.includes(route) ? "on" : ""}`}
          data-testid={`nav-${item.id}`}
          onClick={() => setRoute(item.id)}
        >
          <UiIcon name={item.icon} />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
  const actions = (
    <>
      <button
        className="ico-btn"
        title="模拟收到好友切磋"
        onClick={() => useDojoStore.getState().triggerDemoInvite()}
      >
        <UiIcon name="swords" />
        {incomingInvite && <i className="rdot" />}
      </button>
      <button className="ico-btn" title="个人设置" onClick={() => setRoute("profile")}>
        <UiIcon name="settings" />
      </button>
    </>
  );
  const user = (
    <button className="user-chip" onClick={() => setRoute("profile")}>
      <TrainerAvatar attribute={account.avatar} size={30} />
      {account.nickname}
    </button>
  );
  const title =
    route === "gallery"
      ? "卡牌图鉴"
      : route === "builder"
        ? "卡组构筑"
        : NAV_ITEMS.find((t) => t.id === route)?.label;
  return (
    <div className={isMobile ? "dojo screen" : "dojo"} data-route={route}>
      {hideShellChrome ? (
        children
      ) : isMobile ? (
        <>
          <MobileStatus />
          {route !== "builder" && (
            <div className="m-top">
              {user}
              <div className="m-top-r">{actions}</div>
            </div>
          )}
          <main key={route} className="m-scroll">
            {children}
          </main>
          {nav}
          <div className="m-home" style={{ background: "white" }} />
        </>
      ) : (
        <div className="w-shell">
          <aside className="w-rail">
            <button
              className="logo rail-logo"
              aria-label="Open Poké Dojo 主页"
              onClick={() => setRoute("home")}
            >
              <Emblem />
            </button>
            {nav}
            <div className="rail-foot">{actions}</div>
          </aside>
          <div className="w-main">
            <header className="w-bar">
              <h1>{title}</h1>
              <div className="w-bar-r">{user}</div>
            </header>
            <main key={route} className="w-body">
              {children}
            </main>
          </div>
        </div>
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
