import { useDrawerSwipe } from "../../hooks/useDrawerSwipe";
import { useEffect, useState } from "react";
import type { Format } from "@open-poke-dojo/cards";
import type { Difficulty } from "@open-poke-dojo/simulator";
import { useDojoStore } from "../../services/dojoStore";
import { usePrintFaces, useDecksQuery } from "../../services/queries";
import { useIsMobile } from "../../hooks/useViewport";
import { deckPrintIds } from "../../utils/deckHelpers";
import { catalog } from "../../services/catalog";

function usePendingRoomCode(initial: string | undefined, showToast: (msg: string) => void) {
  const pendingRoomCode = useDojoStore((s) => s.pendingRoomCode);
  const setPendingRoomCode = useDojoStore((s) => s.setPendingRoomCode);
  const [joinCode, setJoinCode] = useState<string>(initial ?? pendingRoomCode ?? "");
  useEffect(() => {
    if (!pendingRoomCode) return;
    setJoinCode(pendingRoomCode);
    setPendingRoomCode(null);
    showToast(`已填入好友房号 ${pendingRoomCode}，可点击加入或观战`);
  }, [pendingRoomCode, setPendingRoomCode, showToast]);
  return [joinCode, setJoinCode] as const;
}

export function useLobbyInputs() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const mode = useDojoStore((s) => s.lobbyMode);
  const setMode = useDojoStore((s) => s.setLobbyMode);
  const serverOnline = useDojoStore((s) => s.serverOnline);
  const authToken = useDojoStore((s) => s.authToken);
  const activeRoom = useDojoStore((s) => s.activeRoom);
  const matchmakingActive = useDojoStore((s) => s.matchmakingActive);
  const startNewDeckDraft = useDojoStore((s) => s.startNewDeckDraft);
  const origin = useDojoStore((s) => s.builderOrigin);
  const resume = origin?.route === "play" ? origin : null;
  const setRoute = useDojoStore((s) => s.setRoute);
  const startMatch = useDojoStore((s) => s.startMatch);
  const joinMatchmaking = useDojoStore((s) => s.joinMatchmaking);
  const leaveMatchmaking = useDojoStore((s) => s.leaveMatchmaking);
  const createFriendRoom = useDojoStore((s) => s.createFriendRoom);
  const joinFriendRoom = useDojoStore((s) => s.joinFriendRoom);
  const leaveFriendRoom = useDojoStore((s) => s.leaveFriendRoom);
  const setFriendRoomReady = useDojoStore((s) => s.setFriendRoomReady);
  const spectateFriendRoom = useDojoStore((s) => s.spectateFriendRoom);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const showToast = useDojoStore((s) => s.showToast);
  const matchError = useDojoStore((s) => s.matchError);
  const { data: decks } = useDecksQuery();

  const defaultDeck = decks.find((d) => d.id === account.defaultDeckId);
  const edited = decks.find((d) => d.id === resume?.editedId);
  useEffect(() => {
    if (resume) useDojoStore.setState({ builderOrigin: null });
  }, [resume]);
  const [selectedFormat, setFormat] = useState<Format>(
    () =>
      edited?.format ??
      (defaultDeck && catalog.formats.includes(defaultDeck.format)
        ? defaultDeck.format
        : catalog.formats[0]!),
  );
  const format = mode === "friend_room" && activeRoom ? activeRoom.format : selectedFormat;
  const matchingFormat = decks.filter((d) => d.format === format);
  // An account may have several decks in this format, but unrelated prints
  // never enter its selection request. The lookup service batches exact IDs.
  const profile = usePrintFaces(
    format,
    matchingFormat.flatMap((deck) => deckPrintIds(deck.cards)),
    matchingFormat.length > 0,
  );
  const profileReady = Boolean(profile.data);
  const [selectedA, setDeckAId] = useState<string | undefined>(resume?.deckAId);
  const [selectedB, setDeckBId] = useState(resume?.deckBId);
  const [soloPreviewSlot, setSoloPreviewSlot] = useState<"A" | "B">(resume?.slot ?? "A");
  const [aiDifficulty, setAiDifficulty] = useState<Difficulty>(resume?.aiDifficulty ?? "tactical");
  const [joinCode, setJoinCode] = usePendingRoomCode(resume?.joinCode, showToast);
  const [allowSpectators, setAllowSpectators] = useState<boolean>(
    resume?.allowSpectators ?? account.settings.allowSpectate,
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [matchingSec, setMatchingSec] = useState(0);

  const isOnlineAuthed = Boolean(serverOnline && authToken);

  const drawer = useDrawerSwipe(() => setMobileDrawerOpen(false), account.settings.dragSensitivity);
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useDojoStore.getState().zoomCard) setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [mobileDrawerOpen]);
  useEffect(() => {
    if (!matchmakingActive) return;
    setMatchingSec(0);
    const timer = window.setInterval(() => setMatchingSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [matchmakingActive]);
  return {
    isMobile,
    account,
    mode,
    setMode,
    activeRoom,
    matchmakingActive,
    startNewDeckDraft,
    setRoute,
    startMatch,
    joinMatchmaking,
    leaveMatchmaking,
    createFriendRoom,
    joinFriendRoom,
    leaveFriendRoom,
    setFriendRoomReady,
    spectateFriendRoom,
    setZoomCard,
    showToast,
    matchError,
    decks,
    defaultDeck,
    setFormat,
    format,
    matchingFormat,
    profile,
    profileReady,
    selectedA,
    setDeckAId,
    selectedB,
    setDeckBId,
    soloPreviewSlot,
    setSoloPreviewSlot,
    aiDifficulty,
    setAiDifficulty,
    joinCode,
    setJoinCode,
    allowSpectators,
    setAllowSpectators,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    importOpen,
    setImportOpen,
    matchingSec,
    isOnlineAuthed,
    drawer,
  } as const;
}

export type LobbyDraftModel = ReturnType<typeof useLobbyInputs>;
