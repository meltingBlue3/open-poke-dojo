import { createPortal } from "react-dom";
import "../components/lobby/lobbyWorkbench.css";
import { ImportDeckModal } from "../components/ImportDeckModal";
import { useLobbyState } from "../components/lobby/useLobbyState";
import { FriendRoomControls } from "../components/lobby/FriendRoomControls";
import { LobbyModeTabs } from "../components/lobby/LobbyModeTabs";
import { LobbyDeckSelector } from "../components/lobby/LobbyDeckSelector";
import { MatchmakingOverlay } from "../components/lobby/MatchmakingOverlay";
import { LobbyDeckDetailPanel } from "../components/lobby/LobbyDeckDetailPanel";
import { LobbyMobileQuickBar } from "../components/lobby/LobbyMobileQuickBar";

export function PlayLobbyScreen() {
  const model = useLobbyState();
  const {
    isMobile,
    mode,
    decks,
    matchmakingActive,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    importOpen,
    setImportOpen,
    drawer,
  } = model;
  const { className: drawerSwipeClass, ...drawerSwipeHandlers } = drawer;

  return (
    <div className={isMobile ? "mobile-play" : "w-play-wrap"}>
      <div className={isMobile ? "" : "w-play-left"}>
        <LobbyModeTabs model={model} />
        {/* Mobile inline Friend Room controls when drawer is closed (avoids duplicate testids) */}
        {isMobile && mode === "friend_room" && !mobileDrawerOpen && (
          <div className="lobby-inline-friend-room">
            <FriendRoomControls model={model} />
          </div>
        )}

        <LobbyDeckSelector model={model} />
      </div>

      {/* Desktop Right Independent Scrollable Deck Detail Panel */}
      {!isMobile && (
        <aside data-testid="lobby-detail-panel" className="w-play-right">
          <LobbyDeckDetailPanel model={model} />
        </aside>
      )}

      {/* Mobile Persistent Bottom Quick-Launch Summary Bar */}
      {isMobile && !mobileDrawerOpen && decks.length > 0 && <LobbyMobileQuickBar model={model} />}

      {/* Mobile 90%-width Right Slide-out Drawer rendered via Portal to document.body */}
      {isMobile &&
        mobileDrawerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-testid="lobby-mobile-drawer-backdrop"
            className="lobby-drawer-backdrop"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <div
              data-testid="lobby-mobile-drawer"
              className={`${drawerSwipeClass} lobby-drawer-panel`}
              onClick={(e) => e.stopPropagation()}
              {...drawerSwipeHandlers}
            >
              <LobbyDeckDetailPanel model={model} />
            </div>
          </div>,
          document.body,
        )}

      {/* Online Matchmaking Radar Overlay */}
      {matchmakingActive && <MatchmakingOverlay model={model} />}
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
