import {
  expandDeck,
  testHandStats,
  type CardCatalogEntry,
  type Format,
} from "@open-poke-dojo/cards/client";
import { cardsForFormat, sampleHand, ensurePrintFaces } from "../../services/catalog";
import { useDojoStore } from "../../services/dojoStore";
import {
  applyCardQuantityChange,
  checkCanAddCard,
  getDeckCardViolations,
  groupAndSortDeckEntries,
  sanitizeDeckName,
  trimExcessDeckCards,
} from "../../utils/deckBuilderUtils";
import type { BuilderDraftModel } from "./useDeckBuilderState";

export type ReadyBuilderDraft = BuilderDraftModel & {
  deck: NonNullable<BuilderDraftModel["deck"]>;
  legality: NonNullable<BuilderDraftModel["legality"]>;
  breakdown: NonNullable<BuilderDraftModel["breakdown"]>;
};

function applyUnsavedDraftAdd(
  draft: ReadyBuilderDraft,
  printId: number,
  delta: number,
  face: CardCatalogEntry | undefined,
) {
  if (delta <= 0 || !face) return;
  const state = useDojoStore.getState();
  const activeDraft = state.unsavedDeckDraft;
  if (!activeDraft || activeDraft.format !== draft.format || state.editingDeckId) return;
  const check = checkCanAddCard([], face, cardsForFormat(draft.format), delta);
  if (!check.allowed) {
    if (check.reason) draft.showToast(check.reason);
    return;
  }
  draft.createDeck(activeDraft.name, activeDraft.format, [{ printId, count: delta }]);
}

function applySavedCardDelta(
  draft: ReadyBuilderDraft,
  printId: number,
  delta: number,
  face: CardCatalogEntry | undefined,
) {
  const state = useDojoStore.getState();
  const latest = state.decks.find((d) => d.id === draft.deck.id);
  const stillEditing = !state.editingDeckId || state.editingDeckId === draft.deck.id;
  if (!latest || latest.format !== draft.format || !stillEditing) return;

  const current = latest.cards.find((c) => c.printId === printId)?.count ?? 0;
  if (delta < 0 && !current) return;
  if (delta > 0 && face) {
    const check = checkCanAddCard(latest.cards, face, cardsForFormat(draft.format), delta);
    if (!check.allowed) {
      if (check.reason) draft.showToast(check.reason);
      return;
    }
  }
  draft.updateDeck(latest.id, {
    cards: applyCardQuantityChange(latest.cards, printId, current + delta),
  });
}

function createAdjustCard(draft: ReadyBuilderDraft) {
  return async (printId: number, delta: number) => {
    try {
      const fetched =
        delta > 0 ? await ensurePrintFaces(draft.format, [printId]) : cardsForFormat(draft.format);
      const face = fetched[printId];
      if (delta > 0 && !face) {
        draft.showToast("这张印刷在当前赛制不可用。");
        return;
      }
      if (useDojoStore.getState().route !== "builder") return;
      if (draft.isUnsavedDraft) {
        applyUnsavedDraftAdd(draft, printId, delta, face);
        return;
      }
      applySavedCardDelta(draft, printId, delta, face);
    } catch {
      draft.showToast("卡牌资料加载失败，请重试。");
    }
  };
}

function createSwitchFormat(draft: ReadyBuilderDraft) {
  const {
    isUnsavedDraft,
    updateNewDeckDraft,
    setSwitchingFormat,
    ids,
    deck,
    format,
    showToast,
    setTestHandOpen,
    setTestSession,
    updateDeck,
  } = draft;
  return async (next: Format) => {
    if (next === format) return;
    if (isUnsavedDraft) {
      updateNewDeckDraft({ format: next });
      return;
    }
    setSwitchingFormat(true);
    try {
      const nextCards = await ensurePrintFaces(next, ids);
      const latest = useDojoStore.getState().decks.find((item) => item.id === deck.id);
      if (!latest || latest.format !== deck.format) return;
      if (latest.cards.some((entry) => !ids.includes(entry.printId))) {
        showToast("卡组已变更，请重新选择赛制。");
        return;
      }
      if (latest.cards.some((entry) => !nextCards[entry.printId])) {
        showToast("这套卡组包含目标赛制不可用卡牌，请先移除再切换赛制。");
        return;
      }
      setTestHandOpen(false);
      setTestSession(null);
      updateDeck(latest.id, { format: next });
    } catch {
      showToast("目标赛制目录加载失败，请重试。");
    } finally {
      setSwitchingFormat(false);
    }
  };
}

export function prepareBuilder(draft: ReadyBuilderDraft) {
  const {
    isUnsavedDraft,
    createDeck,
    updateDeck,
    showToast,
    deck,
    format,
    facesReady,
    legality,
    sortMode,
    setTestHandOpen,
    testSeed,
    setTestSeed,
    setTestSession,
    setRevealPrizes,
    setStatsSummary,
    setSearch,
    setCatFilter,
    setAttributes,
    setSubtype,
    setStage,
    setRuleTag,
    setEnergyKind,
    setMobileTab,
  } = draft;

  const grouped = groupAndSortDeckEntries(deck.cards, format, sortMode);
  const violations = getDeckCardViolations(deck.cards, format, legality);
  const adjustCard = createAdjustCard(draft);
  const switchFormat = createSwitchFormat(draft);

  const removeCard = (printId: number) => {
    if (isUnsavedDraft) return;
    const latest = useDojoStore.getState().decks.find((d) => d.id === deck.id);
    if (!latest || latest.format !== format) return;
    updateDeck(latest.id, { cards: latest.cards.filter((entry) => entry.printId !== printId) });
  };

  const removeUnavailableCards = () => {
    if (isUnsavedDraft) return;
    const faces = cardsForFormat(format);
    const latest = useDojoStore.getState().decks.find((d) => d.id === deck.id);
    if (!latest || latest.format !== format) return;
    updateDeck(latest.id, { cards: latest.cards.filter((entry) => Boolean(faces[entry.printId])) });
    showToast("已移除当前赛制不可用卡牌");
  };

  const trimOverflowCards = () => {
    if (isUnsavedDraft) return;
    const latest = useDojoStore.getState().decks.find((d) => d.id === deck.id);
    if (!latest || latest.format !== format) return;
    updateDeck(latest.id, { cards: trimExcessDeckCards(latest.cards, format) });
    showToast("已将超限卡牌裁剪至规则上限");
  };

  const commitDeckName = (rawName: string): boolean => {
    const trimmed = rawName.trim().slice(0, 64).trim();
    if (!trimmed) return false;
    if (isUnsavedDraft) {
      const activeDraft = useDojoStore.getState().unsavedDeckDraft;
      if (!activeDraft) return false;
      if (trimmed !== activeDraft.name) {
        createDeck(sanitizeDeckName(trimmed), activeDraft.format, []);
      }
      return true;
    }
    if (trimmed !== deck.name) updateDeck(deck.id, { name: trimmed });
    return true;
  };

  const jumpToCatalogPreset = (preset: "basic_pokemon" | "basic_energy") => {
    setSearch("");
    setAttributes([]);
    setSubtype(undefined);
    setRuleTag(undefined);
    setCatFilter(preset === "basic_pokemon" ? "pokemon" : "energy");
    setStage(preset === "basic_pokemon" ? "basic" : undefined);
    setEnergyKind(preset === "basic_energy" ? "basic" : undefined);
    setMobileTab("catalog");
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

  return {
    ...draft,
    grouped,
    violations,
    adjustCard,
    removeCard,
    removeUnavailableCards,
    trimOverflowCards,
    commitDeckName,
    switchFormat,
    jumpToCatalogPreset,
    openTestHand,
  };
}
