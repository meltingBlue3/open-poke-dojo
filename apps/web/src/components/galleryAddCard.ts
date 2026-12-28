import { cardsForFormat, ensurePrintFaces } from "../services/catalog";
import { useDojoStore, type UserDeck } from "../services/dojoStore";
import { deckPrintIds } from "../utils/deckHelpers";
import { applyCardQuantityChange, checkCanAddCard } from "../utils/deckBuilderUtils";

export function resolveTargetDeck(
  decks: readonly UserDeck[],
  editingDeckId: string,
  defaultDeckId: string,
): UserDeck | undefined {
  return (
    decks.find((d) => d.id === editingDeckId) ??
    decks.find((d) => d.id === defaultDeckId) ??
    decks[0]
  );
}

export async function addGalleryCardToDeck(
  zoomCard: NonNullable<ReturnType<typeof useDojoStore.getState>["zoomCard"]>,
  targetDeck: UserDeck,
) {
  const { showToast, setZoomCard, updateDeck } = useDojoStore.getState();
  let faces: Awaited<ReturnType<typeof ensurePrintFaces>>;
  try {
    faces = await ensurePrintFaces(targetDeck.format, [
      zoomCard.printId,
      ...deckPrintIds(targetDeck.cards),
    ]);
  } catch {
    showToast("无法加载目标卡组赛制，请重试。");
    return;
  }
  const state = useDojoStore.getState();
  const latest = resolveTargetDeck(state.decks, state.editingDeckId, state.account.defaultDeckId);
  if (
    state.route !== "gallery" ||
    state.zoomCard !== zoomCard ||
    latest?.id !== targetDeck.id ||
    latest.format !== targetDeck.format
  )
    return;
  const deckFace = faces[zoomCard.printId];
  if (!deckFace) {
    showToast("此卡牌不适用于目标卡组的赛制，请切换赛制或卡组。");
    return;
  }
  setZoomCard(null);
  const check = checkCanAddCard(latest.cards, deckFace, cardsForFormat(latest.format), 1);
  if (!check.allowed) {
    showToast(check.reason ?? "无法加入该卡");
    return;
  }
  const current = latest.cards.find((c) => c.printId === deckFace.printId)?.count ?? 0;
  updateDeck(latest.id, {
    cards: applyCardQuantityChange(latest.cards, deckFace.printId, current + 1),
  });
  showToast(`已将「${deckFace.name}」加入「${latest.name}」`);
}
