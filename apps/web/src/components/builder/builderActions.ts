import { expandDeck, testHandStats, type Format } from "@open-poke-dojo/cards/client";
import { cardsForFormat, sampleHand, ensurePrintFaces } from "../../services/catalog";
import {
  applyCardQuantityChange,
  checkCanAddCard,
  getDeckCardViolations,
  groupAndSortDeckEntries,
  trimExcessDeckCards,
} from "../../utils/deckBuilderUtils";
import type { BuilderDraftModel } from "./useDeckBuilderState";

export type ReadyBuilderDraft = BuilderDraftModel & {
  deck: NonNullable<BuilderDraftModel["deck"]>;
  legality: NonNullable<BuilderDraftModel["legality"]>;
  breakdown: NonNullable<BuilderDraftModel["breakdown"]>;
};

function createAdjustCard(draft: ReadyBuilderDraft) {
  return (printId: string, delta: number) =>
    draft.runEdit(async () => {
      try {
        const faces =
          delta > 0
            ? await ensurePrintFaces(draft.format, [printId])
            : cardsForFormat(draft.format);
        const latest = draft.latest();
        if (!latest || latest.format !== draft.format) return;
        const current = latest.cards.find((c) => c.printId === printId)?.count ?? 0;
        if (delta > 0) {
          const face = faces[printId];
          if (!face) return draft.showToast("这张印刷在当前赛制不可用。");
          const check = checkCanAddCard(latest.cards, face, cardsForFormat(draft.format), delta);
          if (!check.allowed) return draft.showToast(check.reason ?? "已达卡牌数量上限");
        }
        draft.patch({ cards: applyCardQuantityChange(latest.cards, printId, current + delta) });
      } catch {
        draft.showToast("卡牌资料加载失败，请重试。");
      }
    });
}

function createSwitchFormat(draft: ReadyBuilderDraft) {
  return (next: Format) =>
    draft.runEdit(async () => {
      if (next === draft.format) return;
      draft.setSwitchingFormat(true);
      try {
        const nextCards = await ensurePrintFaces(next, draft.ids);
        const latest = draft.latest();
        if (!latest || latest.format !== draft.format) return;
        if (latest.cards.some((entry) => !nextCards[entry.printId])) {
          draft.showToast("这套卡组包含目标赛制不可用卡牌，请先移除再切换赛制。");
          return;
        }
        draft.setTestHandOpen(false);
        draft.setTestSession(null);
        draft.patch({ format: next });
      } catch {
        draft.showToast("目标赛制目录加载失败，请重试。");
      } finally {
        draft.setSwitchingFormat(false);
      }
    });
}

export function prepareBuilder(draft: ReadyBuilderDraft) {
  const {
    patch,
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
    setSearch,
    setCatFilter,
    setAttributes,
    setSubtype,
    setStage,
    setEnergyKind,
    setMobileTab,
  } = draft;

  const grouped = groupAndSortDeckEntries(deck.cards, format);
  const violations = getDeckCardViolations(deck.cards, format, legality);
  const adjustCard = createAdjustCard(draft);
  const switchFormat = createSwitchFormat(draft);

  const removeCard = (printId: string) => {
    const latest = draft.latest();
    if (!latest || latest.format !== format) return;
    patch({ cards: latest.cards.filter((entry) => entry.printId !== printId) });
  };

  const removeUnavailableCards = () => {
    const faces = cardsForFormat(format);
    const latest = draft.latest();
    if (!latest || latest.format !== format) return;
    patch({ cards: latest.cards.filter((entry) => Boolean(faces[entry.printId])) });
    showToast("已移除当前赛制不可用卡牌");
  };

  const trimOverflowCards = () => {
    const latest = draft.latest();
    if (!latest || latest.format !== format) return;
    patch({ cards: trimExcessDeckCards(latest.cards, format) });
    showToast("已将超限卡牌裁剪至规则上限");
  };

  const jumpToCatalogPreset = (preset: "basic_pokemon" | "basic_energy") => {
    setSearch("");
    setAttributes([]);
    setSubtype(undefined);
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
    switchFormat,
    jumpToCatalogPreset,
    openTestHand,
  };
}
