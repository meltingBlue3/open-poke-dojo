import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { useCatalogBrowse, useBrowseSearch } from "../../services/catalogBrowse";
import { useCallback, useMemo, useState } from "react";
import { expandDeck, testHandStats, type Format } from "@open-poke-dojo/cards/client";
import {
  cardsForFormat,
  catalog as activeCatalog,
  sampleHand,
  ensurePrintFaces,
} from "../../services/catalog";
import { useDojoStore } from "../../services/dojoStore";
import { usePrintFaces, useDecksQuery } from "../../services/queries";
import { useIsMobile } from "../../hooks/useViewport";
import { checkDeckLegality, getDeckBreakdown } from "../../utils/deckHelpers";

type TestHandSession = ReturnType<typeof sampleHand>;

export function useDeckBuilderState() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const editingDeckId = useDojoStore((s) => s.editingDeckId);
  const updateDeck = useDojoStore((s) => s.updateDeck);
  const showToast = useDojoStore((s) => s.showToast);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  const { data: decks } = useDecksQuery();
  const createDeck = useDojoStore((s) => s.createDeck);
  const [importOpen, setImportOpen] = useState(false);

  const deck = decks.find((d) => d.id === editingDeckId) ?? decks[0] ?? null;
  const format = deck?.format ?? activeCatalog.formats[0]!;
  const ids = deck?.cards.map((entry) => entry.printId) ?? [];
  const deckFaces = usePrintFaces(format, ids, Boolean(deck));
  const facesReady = ids.length === 0 || Boolean(deckFaces.data && !deckFaces.isError);
  const [selection, setSelection] = useState<{
    row: PublicCatalogBrowseRow;
    format: Format;
  } | null>(null);
  const dismissSelection = useCallback(() => setSelection(null), []);
  const [switchingFormat, setSwitchingFormat] = useState(false);
  const scopedCards = cardsForFormat(format);
  const legality = deck ? checkDeckLegality(deck.cards, deck.format) : null;
  const breakdown = deck ? getDeckBreakdown(deck.cards, deck.format) : null;

  const [mobileTab, setMobileTab] = useState<"deck" | "catalog">("deck");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [attribute, setAttribute] = useState<number | null>(null);
  const [catFilter, setCatFilter] = useState<"all" | "pokemon" | "trainer" | "energy">("all");

  // Test Hand Simulator Modal state
  const [testHandOpen, setTestHandOpen] = useState(false);
  const [testSeed, setTestSeed] = useState(202612);
  const [testSession, setTestSession] = useState<TestHandSession | null>(null);
  const [revealPrizes, setRevealPrizes] = useState(false);
  const [statsSummary, setStatsSummary] = useState<ReturnType<typeof testHandStats> | null>(null);

  const countMap = useMemo(() => {
    const m = new Map<number, number>();
    if (!deck) return m;
    for (const item of deck.cards) m.set(item.printId, item.count);
    return m;
  }, [deck]);

  const { q, settled } = useBrowseSearch(search);
  const browse = useCatalogBrowse(
    {
      format,
      q,
      category: catFilter,
      attributes: attribute === null ? [] : [attribute],
      availability: "playable",
    },
    settled && Boolean(deck) && (!isMobile || mobileTab === "catalog"),
  );
  return {
    ids,
    isMobile,
    account,
    editingDeckId,
    updateDeck,
    showToast,
    setZoomCard,
    decks,
    createDeck,
    importOpen,
    setImportOpen,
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
    search,
    setSearch,
    attribute,
    setAttribute,
    catFilter,
    setCatFilter,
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

export function prepareBuilder(
  draft: BuilderDraftModel & {
    deck: NonNullable<BuilderDraftModel["deck"]>;
    legality: NonNullable<BuilderDraftModel["legality"]>;
    breakdown: NonNullable<BuilderDraftModel["breakdown"]>;
  },
) {
  const {
    updateDeck,
    showToast,
    deck,
    format,
    facesReady,
    legality,
    setTestHandOpen,
    testSeed,
    setTestSeed,
    setTestSession,
    setRevealPrizes,
    setStatsSummary,
  } = draft;
  const adjustCard = async (printId: number, delta: number) => {
    try {
      if (delta > 0 && !(await ensurePrintFaces(format, [printId]))[printId]) {
        showToast("这张印刷在当前赛制不可用。");
        return;
      }
      const state = useDojoStore.getState();
      const latest = state.decks.find((d) => d.id === deck.id);
      if (
        !latest ||
        latest.format !== format ||
        state.route !== "builder" ||
        (state.editingDeckId && state.editingDeckId !== deck.id)
      )
        return;
      const current = latest.cards.find((c) => c.printId === printId)?.count ?? 0;
      if (
        (delta > 0 && latest.cards.reduce((n, c) => n + c.count, 0) >= 60) ||
        (delta < 0 && !current)
      )
        return;
      const next = Math.max(0, current + delta);
      const nextCards = latest.cards
        .filter((c) => c.printId !== printId)
        .concat(next ? [{ printId, count: next }] : []);
      updateDeck(latest.id, { cards: nextCards });
    } catch {
      showToast("卡牌资料加载失败，请重试。");
    }
  };

  const openTestHand = (nextSeed?: number) => {
    if (!facesReady || !legality.legal) return;
    const seedToUse = nextSeed ?? testSeed + 17;
    const expanded = expandDeck(deck.cards);
    const session = sampleHand(expanded, seedToUse, deck.format);
    const stats = testHandStats(100, (i) => sampleHand(expanded, seedToUse + i, deck.format));
    setTestSeed(seedToUse);
    setTestSession(session);
    setStatsSummary(stats);
    setRevealPrizes(false);
    setTestHandOpen(true);
  };
  return { ...draft, adjustCard, openTestHand };
}

export type BuilderModel = ReturnType<typeof prepareBuilder>;

export type TestHandModel = BuilderModel & {
  testSession: NonNullable<BuilderModel["testSession"]>;
};
