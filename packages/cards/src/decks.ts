import type { Format } from "./catalog-types.js";
export interface DeckCardEntry {
  printId: number;
  count: number;
}
export interface PresetDeck {
  id: string;
  name: string;
  format: Format;
  accentHex: string;
  cards: DeckCardEntry[];
}
export function validDraft(cards: DeckCardEntry[]) {
  return (
    cards.length <= 60 &&
    cards.every(
      (c) =>
        Number.isSafeInteger(c.printId) &&
        c.printId > 0 &&
        Number.isSafeInteger(c.count) &&
        c.count > 0,
    ) &&
    cards.reduce((n, c) => n + c.count, 0) <= 60 &&
    new Set(cards.map((c) => c.printId)).size === cards.length
  );
}
export function checked(cards: DeckCardEntry[]) {
  if (!validDraft(cards)) throw Error("invalid deck entries");
  return cards;
}
export const expandDeck = (cards: DeckCardEntry[]) =>
  checked(cards).flatMap(({ printId, count }) => Array<number>(count).fill(printId));
