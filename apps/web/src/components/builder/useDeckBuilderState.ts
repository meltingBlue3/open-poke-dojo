import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import {
  useCatalogBrowse,
  useBrowseSearch,
  type EnergyKindFilter,
  type PokemonStageFilter,
  type TrainerSubtypeFilter,
} from "../../services/catalogBrowse";
import { useCallback, useMemo, useState } from "react";
import type { testHandStats, Format } from "@open-poke-dojo/cards/client";
import { cardsForFormat, type sampleHand } from "../../services/catalog";
import { useDojoStore, type UserDeck } from "../../services/dojoStore";
import { usePrintFaces, useDecksQuery } from "../../services/queries";
import { useIsMobile } from "../../hooks/useViewport";
import { checkDeckLegality, getDeckBreakdown } from "../../utils/deckHelpers";
import { defaultPublicFormat, type DeckSortMode } from "../../utils/deckBuilderUtils";
import { prepareBuilder } from "./builderActions";

export { prepareBuilder };

type TestHandSession = ReturnType<typeof sampleHand>;
export const UNSAVED_DRAFT_ID = "__unsaved_draft__";

function resolveBuilderDeck(
  decks: readonly UserDeck[],
  editingDeckId: string,
  unsavedDeckDraft: { name: string; format: Format } | null,
): { deck: UserDeck | null; isUnsavedDraft: boolean } {
  if (unsavedDeckDraft && !editingDeckId) {
    return {
      isUnsavedDraft: true,
      deck: {
        id: UNSAVED_DRAFT_ID,
        revision: 0,
        name: unsavedDeckDraft.name,
        format: unsavedDeckDraft.format,
        accentHex: "#2F80ED",
        cards: [],
        updatedAt: "未保存草稿",
      },
    };
  }
  return {
    isUnsavedDraft: false,
    deck: decks.find((d) => d.id === editingDeckId) ?? decks[0] ?? null,
  };
}

function useBuilderStoreBindings() {
  return {
    account: useDojoStore((s) => s.account),
    editingDeckId: useDojoStore((s) => s.editingDeckId),
    unsavedDeckDraft: useDojoStore((s) => s.unsavedDeckDraft),
    deckSyncStatus: useDojoStore((s) => s.deckSyncStatus),
    deckSyncError: useDojoStore((s) => s.deckSyncError),
    setRoute: useDojoStore((s) => s.setRoute),
    setEditingDeckId: useDojoStore((s) => s.setEditingDeckId),
    startNewDeckDraft: useDojoStore((s) => s.startNewDeckDraft),
    updateNewDeckDraft: useDojoStore((s) => s.updateNewDeckDraft),
    clearNewDeckDraft: useDojoStore((s) => s.clearNewDeckDraft),
    createDeck: useDojoStore((s) => s.createDeck),
    updateDeck: useDojoStore((s) => s.updateDeck),
    duplicateDeck: useDojoStore((s) => s.duplicateDeck),
    deleteDeck: useDojoStore((s) => s.deleteDeck),
    refreshDecks: useDojoStore((s) => s.refreshDecks),
    updateProfile: useDojoStore((s) => s.updateProfile),
    openLobbyWithMode: useDojoStore((s) => s.openLobbyWithMode),
    showToast: useDojoStore((s) => s.showToast),
    setZoomCard: useDojoStore((s) => s.setZoomCard),
  };
}

function useBuilderFilterState() {
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<"all" | "pokemon" | "trainer" | "energy">("all");
  const [attributes, setAttributes] = useState<number[]>([]);
  const [subtype, setSubtype] = useState<TrainerSubtypeFilter | undefined>(undefined);
  const [stage, setStage] = useState<PokemonStageFilter | undefined>(undefined);
  const [ruleTag, setRuleTag] = useState<string | undefined>(undefined);
  const [energyKind, setEnergyKind] = useState<EnergyKindFilter | undefined>(undefined);
  const [dedupeNames, setDedupeNames] = useState(false);
  return {
    search,
    setSearch,
    catFilter,
    setCatFilter,
    attributes,
    setAttributes,
    subtype,
    setSubtype,
    stage,
    setStage,
    ruleTag,
    setRuleTag,
    energyKind,
    setEnergyKind,
    dedupeNames,
    setDedupeNames,
  };
}

export function useDeckBuilderState() {
  const isMobile = useIsMobile();
  const store = useBuilderStoreBindings();
  const filters = useBuilderFilterState();
  const { data: decks } = useDecksQuery();
  const { deck, isUnsavedDraft } = resolveBuilderDeck(
    decks,
    store.editingDeckId,
    store.unsavedDeckDraft,
  );
  const format = deck?.format ?? defaultPublicFormat();
  const ids = useMemo(() => deck?.cards.map((entry) => entry.printId) ?? [], [deck]);
  const deckFaces = usePrintFaces(format, ids, Boolean(deck && ids.length > 0));
  const facesReady = ids.length === 0 || Boolean(deckFaces.data && !deckFaces.isError);

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [selection, setSelection] = useState<{
    row: PublicCatalogBrowseRow;
    format: Format;
  } | null>(null);
  const dismissSelection = useCallback(() => setSelection(null), []);
  const [switchingFormat, setSwitchingFormat] = useState(false);
  const [mobileTab, setMobileTab] = useState<"deck" | "catalog">("deck");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [sortMode, setSortMode] = useState<DeckSortMode>("structure");
  const [testHandOpen, setTestHandOpen] = useState(false);
  const [testSeed, setTestSeed] = useState(202612);
  const [testSession, setTestSession] = useState<TestHandSession | null>(null);
  const [revealPrizes, setRevealPrizes] = useState(false);
  const [statsSummary, setStatsSummary] = useState<ReturnType<typeof testHandStats> | null>(null);

  const scopedCards = cardsForFormat(format);
  const legality = deck ? checkDeckLegality(deck.cards, deck.format) : null;
  const breakdown = deck ? getDeckBreakdown(deck.cards, deck.format) : null;
  const countMap = useMemo(() => {
    const m = new Map<number, number>();
    if (!deck) return m;
    for (const item of deck.cards) m.set(item.printId, item.count);
    return m;
  }, [deck]);

  const { q, settled } = useBrowseSearch(filters.search);
  const browse = useCatalogBrowse(
    {
      format,
      q,
      category: filters.catFilter,
      attributes: filters.catFilter === "pokemon" ? filters.attributes : [],
      subtype: filters.catFilter === "trainer" ? filters.subtype : undefined,
      stage: filters.catFilter === "pokemon" ? filters.stage : undefined,
      ruleTag: filters.ruleTag,
      energyKind: filters.catFilter === "energy" ? filters.energyKind : undefined,
      dedupe: filters.dedupeNames ? "name" : undefined,
      availability: "playable",
    },
    settled && Boolean(deck) && (!isMobile || mobileTab === "catalog"),
  );

  return {
    ids,
    isMobile,
    ...store,
    ...filters,
    decks,
    isUnsavedDraft,
    importOpen,
    setImportOpen,
    exportOpen,
    setExportOpen,
    deleteConfirmOpen,
    setDeleteConfirmOpen,
    deck,
    format,
    deckFaces,
    facesReady,
    selection,
    setSelection,
    dismissSelection,
    switchingFormat,
    setSwitchingFormat,
    scopedCards,
    legality,
    breakdown,
    mobileTab,
    setMobileTab,
    viewMode,
    setViewMode,
    sortMode,
    setSortMode,
    testHandOpen,
    setTestHandOpen,
    testSeed,
    setTestSeed,
    testSession,
    setTestSession,
    revealPrizes,
    setRevealPrizes,
    statsSummary,
    setStatsSummary,
    countMap,
    browse,
  } as const;
}

export type BuilderDraftModel = ReturnType<typeof useDeckBuilderState>;
export type BuilderModel = ReturnType<typeof prepareBuilder>;
export type TestHandModel = BuilderModel & {
  testSession: NonNullable<BuilderModel["testSession"]>;
};
