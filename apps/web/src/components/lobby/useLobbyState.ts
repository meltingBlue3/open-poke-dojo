import { useDojoStore, type UserDeck } from "../../services/dojoStore";
import { useLobbyInputs } from "./useLobbyInputs";
import { resolveLobbyDecks } from "./resolveLobbyDecks";

export function useLobbyState() {
  const selections = resolveLobbyDecks(useLobbyInputs());
  const {
    isMobile,
    account,
    mode,
    activeRoom,
    startMatch,
    joinMatchmaking,
    createFriendRoom,
    setFriendRoomReady,
    format,
    setDeckAId,
    setDeckBId,
    soloPreviewSlot,
    aiDifficulty,
    allowSpectators,
    setMobileDrawerOpen,
    deckA,
    deckB,
    canLaunch,
  } = selections;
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
  const editLobbyDeck = (editedId: string) => {
    useDojoStore.getState().editDeckFrom(editedId, {
      route: "play",
      editedId,
      deckAId: selections.deckAId,
      deckBId: selections.deckBId,
      slot: soloPreviewSlot,
      aiDifficulty,
      allowSpectators,
      joinCode: selections.joinCode,
    });
  };
  return { ...selections, handleLaunch, handleSelectDeckCard, editLobbyDeck };
}

export type LobbyModel = ReturnType<typeof useLobbyState>;

export type ActiveRoomModel = LobbyModel & {
  activeRoom: NonNullable<LobbyModel["activeRoom"]>;
};

export type SelectedPairModel = LobbyModel & {
  deckA: NonNullable<LobbyModel["deckA"]>;
  deckB: NonNullable<LobbyModel["deckB"]>;
};

export type DeckDetailModel = LobbyModel & {
  inspectedDeck: NonNullable<LobbyModel["inspectedDeck"]>;
  inspectedLegality: NonNullable<LobbyModel["inspectedLegality"]>;
  inspectedBreakdown: NonNullable<LobbyModel["inspectedBreakdown"]>;
};
