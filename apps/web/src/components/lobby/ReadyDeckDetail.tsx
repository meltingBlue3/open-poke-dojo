import type { DeckDetailModel } from "./useLobbyState";
import { FriendRoomControls } from "./FriendRoomControls";
import { DeckDetailHeader } from "./DeckDetailHeader";
import { DeckDetailPreview } from "./DeckDetailPreview";
import { AiPracticeControls } from "./AiPracticeControls";
import { DeckCardBreakdown } from "./DeckCardBreakdown";
import { LobbyLaunchSection } from "./LobbyLaunchSection";
import { SoloMirrorControls } from "./SoloMirrorControls";

export function ReadyDeckDetail({ model }: { model: DeckDetailModel }) {
  const { mode, deckA, deckB } = model;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* Panel Header */}
      <DeckDetailHeader model={model} />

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
        <DeckDetailPreview model={model} />
        {/* Mode-specific Controls */}
        {mode === "solo_mirror" && deckA && deckB && (
          <SoloMirrorControls model={{ ...model, deckA, deckB }} />
        )}

        {mode === "ai_practice" && <AiPracticeControls model={model} />}

        {mode === "friend_room" && <FriendRoomControls model={model} />}

        {/* Ratio Bar & Grouped Card Thumbnails */}
        <DeckCardBreakdown model={model} />
      </div>

      {/* Pinned Launch Bar */}
      <LobbyLaunchSection model={model} />
    </div>
  );
}
