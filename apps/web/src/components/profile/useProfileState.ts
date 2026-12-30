import { useEffect, useState } from "react";
import { catalog } from "../../services/catalog";
import type { MatchMode } from "@open-poke-dojo/protocol";
import { getPlaymatTheme } from "@open-poke-dojo/ui";
import { useDojoStore, type MatchHistoryRecord } from "../../services/dojoStore";
import { useMatchHistoryQuery, usePrintFaces } from "../../services/queries";
import { useIsMobile } from "../../hooks/useViewport";
import { loadReplayTimeline } from "./loadReplayTimeline";

export type ProfileSubTab = "card" | "history" | "cosmetics" | "settings";

export function useProfileState() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const updateCosmetics = useDojoStore((s) => s.updateCosmetics);
  const updateSettings = useDojoStore((s) => s.updateSettings);
  const logout = useDojoStore((s) => s.logout);
  const changePassword = useDojoStore((s) => s.changePassword);
  const deleteAccount = useDojoStore((s) => s.deleteAccount);
  const hasActiveMatch = useDojoStore((s) => Boolean(s.activeMatch && !s.activeMatch.ended));
  const showToast = useDojoStore((s) => s.showToast);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const refreshMatchHistory = useDojoStore((s) => s.refreshMatchHistory);
  const fetchMatchReplay = useDojoStore((s) => s.fetchMatchReplay);
  const { data: history } = useMatchHistoryQuery();

  const entry = useDojoStore((s) => s.profileEntry);
  const [subTab, setSubTab] = useState<ProfileSubTab>(entry?.section ?? "card");
  const decks = useDojoStore((s) => s.decks);
  const previewDeck = decks.find((deck) => deck.id === account.defaultDeckId) ?? decks[0];
  // Preview two cards the player actually owns. No discovery sweep on a settings screen.
  const previewIds = previewDeck?.cards.slice(0, 2).map((entry) => entry.printId) ?? [];
  const preview = usePrintFaces(
    previewDeck?.format ?? catalog.formats[0]!,
    previewIds,
    subTab === "cosmetics" && previewIds.length > 0,
  );
  const [previewA, previewB] = previewIds.map((id) => preview.data?.[id]);
  const [editingNick, setEditingNick] = useState(false);
  const [nickDraft, setNickDraft] = useState(account.nickname);
  const [historyFilter, setHistoryFilter] = useState<"all" | MatchMode>("all");
  const [timelineRecord, setTimelineRecord] = useState<MatchHistoryRecord | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);

  useEffect(() => {
    if (subTab === "history") {
      void refreshMatchHistory();
    }
  }, [subTab, refreshMatchHistory]);
  const openReplayModal = loadReplayTimeline(fetchMatchReplay, setTimelineRecord, setReplayLoading);
  useEffect(() => {
    if (!entry) return;
    setSubTab(entry.section);
    if (entry.match) void openReplayModal(entry.match);
    else setTimelineRecord(null);
  }, [entry]);
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

  const filteredHistory = history.filter((item) =>
    historyFilter === "all" ? true : item.mode === historyFilter,
  );
  return {
    isMobile,
    account,
    updateProfile,
    updateCosmetics,
    updateSettings,
    logout,
    changePassword,
    deleteAccount,
    hasActiveMatch,
    showToast,
    setZoomCard,
    history,
    subTab,
    setSubTab,
    decks,
    previewA,
    previewB,
    editingNick,
    setEditingNick,
    nickDraft,
    setNickDraft,
    historyFilter,
    setHistoryFilter,
    timelineRecord,
    setTimelineRecord,
    replayLoading,
    openReplayModal,
    playmat,
    filteredHistory,
  };
}

export type ProfileModel = ReturnType<typeof useProfileState>;
