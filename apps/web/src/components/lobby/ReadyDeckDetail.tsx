import type { DeckDetailModel } from "./useLobbyState";
import { FriendRoomControls } from "./FriendRoomControls";
import { DeckDetailHeader } from "./DeckDetailHeader";
import { DeckValidationNotice } from "./DeckValidationNotice";
import { AiPracticeControls } from "./AiPracticeControls";
import { DeckCardBreakdown } from "./DeckCardBreakdown";
import { LobbyLaunchSection } from "./LobbyLaunchSection";
import { SoloMirrorControls } from "./SoloMirrorControls";

export function ReadyDeckDetail({ model }: { model: DeckDetailModel }) {
  const { mode, deckA, deckB } = model;
  return (
    <div className="lobby-detail-shell">
      <DeckDetailHeader model={model} />

      <div className="lobby-detail-scroll">
        <DeckValidationNotice model={model} />

        {mode === "solo_mirror" && deckA && deckB && (
          <SoloMirrorControls model={{ ...model, deckA, deckB }} />
        )}

        {mode === "ai_practice" && <AiPracticeControls model={model} />}

        {mode === "friend_room" && <FriendRoomControls model={model} />}

        <DeckCardBreakdown model={model} />
      </div>

      <LobbyLaunchSection model={model} />
    </div>
  );
}
