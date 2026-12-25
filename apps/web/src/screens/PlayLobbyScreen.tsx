import { ImportDeckModal } from "../components/ImportDeckModal";
import { useLobbyState } from "../components/lobby/useLobbyState";
import { FriendRoomControls } from "../components/lobby/FriendRoomControls";
import { LobbyModeTabs } from "../components/lobby/LobbyModeTabs";
import { LobbyDeckSelector } from "../components/lobby/LobbyDeckSelector";
import { MatchmakingOverlay } from "../components/lobby/MatchmakingOverlay";
import { LobbyDeckDetailPanel } from "../components/lobby/LobbyDeckDetailPanel";

export function PlayLobbyScreen() {
  const model = useLobbyState();
  const {
    isMobile,
    mode,
    matchmakingActive,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    importOpen,
    setImportOpen,
    drawer,
  } = model;
  return (
    <div className={isMobile ? "mobile-play" : "w-play-wrap"}>
      <div className={isMobile ? "" : "w-play-left"}>
        <LobbyModeTabs model={model} />
        {/* Mobile inline Friend Room controls when drawer is closed (avoids duplicate testids) */}
        {isMobile && mode === "friend_room" && !mobileDrawerOpen && (
          <div style={{ marginBottom: 14 }}>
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
            <LobbyDeckDetailPanel model={model} />
          </div>
        </div>
      )}

      {/* Online Matchmaking Radar Overlay */}
      {matchmakingActive && <MatchmakingOverlay model={model} />}
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
