import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CardZoomModal, TrainerAvatar, UiIcon, type UiIconName } from "@open-poke-dojo/ui";
import { ensurePrintFaces } from "../services/catalog";
import { useDojoStore, type AppRoute } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { checkDeckForPlay, deckPrintIds, formatLabel } from "../utils/deckHelpers";
import { Emblem } from "./Brand";
import { EffectiveCardRules } from "./EffectiveCardRules";
import { NotificationsButton } from "./shell/NotificationsPopover";
import { ShellOverlays } from "./shell/ShellOverlays";
import { InviteDeckDialog } from "./shell/InviteDeckDialog";
import { AboutModal, REPO_URL } from "./shell/AboutModal";
import { GuideModal } from "./shell/GuideModal";
import { ConnectionBadge } from "./shell/ConnectionBadge";
import headerStyles from "./shell/ShellInfoModals.module.css";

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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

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
  const decks = useDojoStore((s) => s.decks);
  const requests = useDojoStore((s) => s.friendRequests).filter((r) => r.status === "pending");
  const respondFriendRequest = useDojoStore((s) => s.respondFriendRequest);

  const [inviteChoice, setInviteChoice] = useState<{
    inviteId: string;
    ids: string[];
    deckId: string;
  } | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const handleCloseZoom = useCallback(() => {
    setZoomCard(null);
    setZoomCollection(null);
  }, [setZoomCard, setZoomCollection]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => clearToast(), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage, clearToast]);

  useEffect(() => {
    if (!account.loggedIn || route === "login" || route === "onboard") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      setAboutOpen(false);
      setGuideOpen((prev) => !prev);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [account.loggedIn, route]);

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
      setInviteChoice({
        inviteId: incomingInvite.id,
        ids: compatible.map((d) => d.id),
        deckId: defaultDeck.id,
      });
      return;
    }
    showToast("无法加入好友房，请检查网络连接和房号");
  };
  const confirmInvite = () => {
    if (!inviteChoice || inviteChoice.inviteId !== incomingInvite?.id) return;
    setInviteChoice(null);
    const join = () => {
      if (useDojoStore.getState().incomingInvite?.id !== incomingInvite.id) return;
      openLobbyWithMode("friend_room");
      void joinFriendRoom(incomingInvite.roomCode, inviteChoice.deckId, incomingInvite.format);
    };
    const guard = useDojoStore.getState().guardBuilderExit;
    if (guard) guard(join);
    else join();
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
            <header className={`m-top ${headerStyles.mobileHeader}`} data-testid="mobile-header">
              <div className={headerStyles.mobileBrandGroup}>
                <button
                  type="button"
                  className={headerStyles.mobileBrandBtn}
                  aria-label="Open Poké Dojo 主页"
                  onClick={() => setRoute("home")}
                >
                  <Emblem />
                </button>
                <h1 className={headerStyles.mobilePageTitle}>{title}</h1>
                <ConnectionBadge compact />
              </div>
              <div className={headerStyles.mobileRight}>
                <button
                  type="button"
                  className={headerStyles.mobileIconBtn}
                  title="操作指南与快捷键"
                  aria-label="操作指南与快捷键"
                  data-testid="shell-guide-btn"
                  onClick={() => setGuideOpen(true)}
                >
                  <UiIcon name="help-circle" size={17} />
                </button>
                <button
                  type="button"
                  className={headerStyles.mobileIconBtn}
                  title="关于与开源声明"
                  aria-label="关于与开源声明"
                  data-testid="shell-about-btn"
                  onClick={() => setAboutOpen(true)}
                >
                  <UiIcon name="info" size={17} />
                </button>
                {actions}
                <button
                  type="button"
                  className={headerStyles.mobileAvatarBtn}
                  aria-label={`个人中心：${account.nickname}`}
                  data-testid="mobile-user-btn"
                  onClick={() => setRoute("profile")}
                >
                  <TrainerAvatar attribute={account.avatar} size={28} />
                </button>
              </div>
            </header>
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
            <header className="w-bar" data-testid="desktop-header">
              <div className={headerStyles.titleGroup}>
                <h1>{title}</h1>
                <ConnectionBadge />
              </div>
              <div className="w-bar-r">
                <div className={headerStyles.headerActions}>
                  <button
                    type="button"
                    className={headerStyles.headerIconBtn}
                    title="操作指南与快捷键 (?)"
                    aria-label="操作指南与快捷键"
                    data-testid="shell-guide-btn"
                    onClick={() => setGuideOpen(true)}
                  >
                    <UiIcon name="help-circle" size={18} />
                  </button>
                  <button
                    type="button"
                    className={headerStyles.headerIconBtn}
                    title="关于 Open Poké Dojo"
                    aria-label="关于 Open Poké Dojo"
                    data-testid="shell-about-btn"
                    onClick={() => setAboutOpen(true)}
                  >
                    <UiIcon name="info" size={18} />
                  </button>
                  <a
                    href={REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={headerStyles.headerIconBtn}
                    title="GitHub 开源仓库"
                    aria-label="GitHub 开源仓库"
                    data-testid="shell-github-link"
                  >
                    <UiIcon name="github" size={18} />
                  </a>
                </div>
                {user}
              </div>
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

      {inviteChoice && inviteChoice.inviteId === incomingInvite?.id && (
        <InviteDeckDialog
          options={decks.filter((d) => inviteChoice.ids.includes(d.id))}
          selected={inviteChoice.deckId}
          onChange={(deckId) => setInviteChoice({ ...inviteChoice, deckId })}
          onCancel={() => setInviteChoice(null)}
          onConfirm={confirmInvite}
        />
      )}
      <GuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />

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
      </CardZoomModal>
    </div>
  );
}
