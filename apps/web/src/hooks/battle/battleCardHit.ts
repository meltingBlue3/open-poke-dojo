import { isCardPrintId } from "@open-poke-dojo/cards/print-id";

export function hitBattleCard<T>(target: Element, catalog: Readonly<Record<string, T>>) {
  const face = target.closest<HTMLElement>("[data-card-print-id]");
  if (!face?.closest(".mat")) return null;
  const print = face.dataset.cardPrintId;
  if (!isCardPrintId(print)) return null;
  const card = catalog[print];
  return card ? { face, print, card } : null;
}
