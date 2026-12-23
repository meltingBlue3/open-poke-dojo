import { ensurePrintFaces } from "../services/catalog";
import { Emblem } from "./Brand";
import { EffectiveCardRules } from "./EffectiveCardRules";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CardZoomModal, TrainerAvatar, UiIcon, type UiIconName } from "@open-poke-dojo/ui";
import { useDojoStore, type AppRoute } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { checkDeckForPlay, deckPrintIds, formatLabel, modeLabel } from "../utils/deckHelpers";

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
  const serverOnline = useDojoStore((s) => s.serverOnline);
  const authToken = useDojoStore((s) => s.authToken);
  const joinFriendRoom = useDojoStore((s) => s.joinFriendRoom);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const zoomCard = useDojoStore((s) => s.zoomCard);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const zoomCollection = useDojoStore((s) => s.zoomCollection);
  const setZoomCollection = useDojoStore((s) => s.setZoomCollection);
  const handleCloseZoom = useCallback(() => {
    setZoomCard(null);
    setZoomCollection(null);
  }, [setZoomCard, setZoomCollection]);
  const toastMessage = useDojoStore((s) => s.toastMessage);
  const clearToast = useDojoStore((s) => s.clearToast);
  const showToast = useDojoStore((s) => s.showToast);
  const updateDeck = useDojoStore((s) => s.updateDeck);
  const decks = useDojoStore((s) => s.decks);

  const currentDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0];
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

  const showFloatingMatchPill = !hideShellChrome && activeMatch !== null && !activeMatch.ended;

  const handleAcceptInvite = async () => {
    if (!incomingInvite) return;
    try {
      const matching = useDojoStore
        .getState()
        .decks.filter((deck) => deck.format === incomingInvite.format);
      await ensurePrintFaces(
        incomingInvite.format,
        matching.flatMap((deck) => deckPrintIds(deck.cards)),
      );
    } catch {
      showToast("无法加载邀请对应赛制，请重试。");
      return;
    }
    if (useDojoStore.getState().incomingInvite?.id !== incomingInvite.id) return;
    const compatible = useDojoStore
      .getState()
      .decks.filter((d) => checkDeckForPlay(d, incomingInvite.format).legal);
    const defaultDeck = compatible.find((d) => d.id === account.defaultDeckId) ?? compatible[0];
    if (!defaultDeck) {
      showToast(`请先构筑一套合法的${formatLabel(incomingInvite.format)}卡组`);
      return;
    }
    if (serverOnline && authToken && /^\d{3}-\d{3}$/.test(incomingInvite.roomCode)) {
      openLobbyWithMode("friend_room");
      void joinFriendRoom(incomingInvite.roomCode, defaultDeck.id, incomingInvite.format);
      return;
    }
    showToast("无法加入好友房，请检查网络连接和房号");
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
  const [notifications, setNotifications] = useState(false);
  const requests = useDojoStore((s) => s.friendRequests).filter((r) => r.status === "pending");
  const respond = useDojoStore((s) => s.respondFriendRequest);
  useEffect(() => {
    if (!notifications) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifications(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [notifications]);
  const actions = (
    <>
      <button
        className="ico-btn"
        title="通知"
        aria-label="通知"
        onClick={() => setNotifications(true)}
      >
        <svg viewBox="0 0 24 24">
          <path d="M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0" />
        </svg>
        {(incomingInvite || requests.length > 0) && <i className="rdot" />}
      </button>
      <button
        className="ico-btn"
        title="系统设置"
        aria-label="系统设置"
        onClick={() => useDojoStore.getState().openProfile("settings")}
      >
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
      {notifications && (
        <div className="notice-shade" onClick={() => setNotifications(false)}>
          <section
            className="card-box"
            role="dialog"
            aria-label="通知"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="box-hd">
              <h3>通知</h3>
              <button
                className="ico-btn"
                aria-label="关闭通知"
                onClick={() => setNotifications(false)}
              >
                <UiIcon name="close" />
              </button>
            </div>
            {!incomingInvite && !requests.length && <p>暂无新通知</p>}
            {incomingInvite && (
              <div className="fr-row">
                <b className="fr-name">{incomingInvite.fromNickname} 邀请切磋</b>
                <button className="btn btn-ghost btn-sm" onClick={dismissInvite}>
                  拒绝
                </button>
                <button
                  className="btn btn-y btn-sm"
                  onClick={() => {
                    setNotifications(false);
                    handleAcceptInvite();
                  }}
                >
                  接受
                </button>
              </div>
            )}
            {requests.map((r) => (
              <div className="fr-row" key={r.id}>
                <TrainerAvatar attribute={r.avatar} size={32} />
                <div className="fr-name">
                  <b>{r.fromNickname}</b>
                  <span>好友申请</span>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => respond(r.id, false)}>
                  忽略
                </button>
                <button className="btn btn-y btn-sm" onClick={() => respond(r.id, true)}>
                  通过
                </button>
              </div>
            ))}
          </section>
        </div>
      )}
      {hideShellChrome ? (
        children
      ) : isMobile ? (
        <>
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
              <div className="w-content" data-testid="app-main-content">
                {children}
              </div>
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
            bottom: isMobile ? "calc(76px + env(safe-area-inset-bottom, 0px))" : 20,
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
      <CardZoomModal card={zoomCard} collection={zoomCollection} onClose={handleCloseZoom}>
        <EffectiveCardRules
          cards={
            zoomCollection?.items.length
              ? zoomCollection.items.map((item) => item.card)
              : zoomCard
                ? [zoomCard]
                : []
          }
        />
        {route === "gallery" && zoomCard && currentDeck && (
          <button
            className="btn btn-y"
            data-testid="gallery-add"
            onClick={async () => {
              let faces: Awaited<ReturnType<typeof ensurePrintFaces>>;
              try {
                faces = await ensurePrintFaces(currentDeck.format, [zoomCard.printId]);
              } catch {
                showToast("无法加载当前卡组赛制，请重试。");
                return;
              }
              const state = useDojoStore.getState();
              const latest =
                state.decks.find((deck) => deck.id === state.account.defaultDeckId) ??
                state.decks[0];
              if (
                state.route !== "gallery" ||
                state.zoomCard !== zoomCard ||
                latest?.id !== currentDeck.id ||
                latest.format !== currentDeck.format
              )
                return;
              const deckFace = faces[zoomCard.printId];
              if (!deckFace) {
                showToast("此卡牌不适用于当前卡组的赛制，请切换赛制或卡组。");
                return;
              }
              const count = latest.cards.find((c) => c.printId === deckFace.printId)?.count ?? 0;
              setZoomCard(null);
              if (latest.cards.reduce((sum, c) => sum + c.count, 0) >= 60) {
                showToast("卡组已满，请先在构筑器移除一张卡");
                return;
              }
              if (count >= 4 && !(deckFace.category === "energy" && deckFace.basic)) {
                showToast("该卡已达同名卡上限");
                return;
              }
              const cards = count
                ? latest.cards.map((c) =>
                    c.printId === zoomCard.printId ? { ...c, count: count + 1 } : c,
                  )
                : [...latest.cards, { printId: zoomCard.printId, count: 1 }];
              updateDeck(currentDeck.id, { cards });
              showToast(`已将「${deckFace.name}」加入「${currentDeck.name}」`);
            }}
          >
            ＋ 加入当前卡组（{currentDeck.name}）
          </button>
        )}
      </CardZoomModal>
    </div>
  );
}
