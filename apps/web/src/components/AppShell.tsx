import { useCallback, useEffect, type ReactNode } from "react";
import { CardZoomModal, TrainerAvatar, UiIcon, type UiIconName } from "@open-poke-dojo/ui";
import { ensurePrintFaces } from "../services/catalog";
import { useDojoStore, type AppRoute } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { checkDeckForPlay, deckPrintIds, formatLabel } from "../utils/deckHelpers";
import { addGalleryCardToDeck, resolveTargetDeck } from "./galleryAddCard";
import { Emblem } from "./Brand";
import { EffectiveCardRules } from "./EffectiveCardRules";
import { NotificationsButton } from "./shell/NotificationsPopover";
import { ShellOverlays } from "./shell/ShellOverlays";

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
  const toastMessage = useDojoStore((s) => s.toastMessage);
  const clearToast = useDojoStore((s) => s.clearToast);
  const showToast = useDojoStore((s) => s.showToast);
  const editingDeckId = useDojoStore((s) => s.editingDeckId);
  const decks = useDojoStore((s) => s.decks);
  const requests = useDojoStore((s) => s.friendRequests).filter((r) => r.status === "pending");
  const respondFriendRequest = useDojoStore((s) => s.respondFriendRequest);

  const handleCloseZoom = useCallback(() => {
    setZoomCard(null);
    setZoomCollection(null);
  }, [setZoomCard, setZoomCollection]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => clearToast(), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage, clearToast]);

  const currentDeck = resolveTargetDeck(decks, editingDeckId, account.defaultDeckId);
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
          type="button"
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
      <NotificationsButton
        isMobile={isMobile}
        incomingInvite={incomingInvite}
        requests={requests}
        onDismissInvite={dismissInvite}
        onAcceptInvite={() => void handleAcceptInvite()}
        onRespondRequest={respondFriendRequest}
      />
      <button
        type="button"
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
    <button type="button" className="user-chip" onClick={() => setRoute("profile")}>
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
              type="button"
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
            <main key={route} className={route === "builder" ? "w-body builder-body" : "w-body"}>
              <div className="w-content" data-testid="app-main-content">
                {children}
              </div>
            </main>
          </div>
        </div>
      )}

      <ShellOverlays
        isMobile={isMobile}
        route={route}
        hasDecks={decks.length > 0}
        showFloatingMatchPill={showFloatingMatchPill}
        activeMatch={activeMatch}
        pendingMatchRequest={pendingMatchRequest}
        incomingInvite={incomingInvite}
        toastMessage={toastMessage}
        onReturnToMatch={() => {
          if (!activeMatch) return;
          setRoute(activeMatch.envelope.view.turn > 0 ? "battle" : "prematch");
        }}
        onAcceptInvite={() => void handleAcceptInvite()}
        onDismissInvite={dismissInvite}
        onConfirmReplaceMatch={confirmReplaceMatch}
        onCancelReplaceMatch={cancelReplaceMatch}
      />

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
            type="button"
            className="btn btn-y"
            data-testid="gallery-add"
            onClick={() => void addGalleryCardToDeck(zoomCard, currentDeck)}
          >
            ＋ 加入卡组（{currentDeck.name}）
          </button>
        )}
      </CardZoomModal>
    </div>
  );
}
