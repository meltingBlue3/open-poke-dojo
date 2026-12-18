import { CARD_CATALOG, type Format } from "./catalog.js";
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
function checked(cards: DeckCardEntry[]) {
  if (!validDraft(cards)) throw Error("invalid deck entries");
  return cards;
}
export const expandDeck = (cards: DeckCardEntry[]) =>
  checked(cards).flatMap(({ printId, count }) => Array<number>(count).fill(printId));
function preset(
  id: string,
  name: string,
  format: Format,
  energy: number,
  ids: number[],
  singles: number[] = [],
): PresetDeck {
  const cards = [
    ...ids.map((printId) => ({ printId, count: 4 })),
    ...singles.map((printId) => ({ printId, count: 1 })),
    { printId: energy, count: 60 - ids.length * 4 - singles.length },
  ];
  return { id, name, format, accentHex: CARD_CATALOG[energy]!.accentHex, cards };
}
export const PRESET_DECKS = [
  preset(
    "deck-charizard-ex",
    "喷火龙 ex 烈炎强攻",
    "standard",
    2,
    [32001, 32002, 32003, 209, 30008, 881, 32007, 9001, 9002, 31031, 30021],
    [11005],
  ),
  preset(
    "deck-gardevoir-ex",
    "沙奈朵 ex 精神拥抱",
    "standard",
    5,
    [32004, 31029, 12713, 16275, 881, 9001, 9002, 30021, 32007, 31031],
  ),
  preset(
    "deck-iron-thorns-ex",
    "铁荆棘 ex 未来压制",
    "standard",
    4,
    [16257, 30009, 9181, 14368, 11000, 11005, 881, 9001, 9002, 31031, 32007],
  ),
  {
    ...preset(
      "deck-porygon-reversal",
      "多边兽乙型 · 逆转奇袭",
      "expanded",
      8,
      [30006, 30007, 212, 30003, 30004, 12786, 2542, 881, 9001, 9002, 31031],
      [30016, 30018],
    ),
    accentHex: "#9299A3",
  },
];
export function exportDeckCode(cards: DeckCardEntry[]) {
  return (
    "OPD1-" +
    checked(cards)
      .map((c) => c.printId + "x" + c.count)
      .join("-")
  );
}
export function parseDeckCode(code: string, catalog: Record<number, unknown>) {
  if (code.trim() === "OPD1-") return [];
  const [version, ...parts] = code.trim().split("-");
  if (version !== "OPD1" || !parts.length || parts.length > 60) throw Error("invalid deck code");
  return checked(
    parts.map((part) => {
      if (!/^[1-9]\d*x[1-9]\d?$/.test(part)) throw Error("invalid entry");
      const [printId = 0, count = 0] = part.split("x").map(Number);
      if (!Object.hasOwn(catalog, printId) || count > 60) throw Error("invalid print or count");
      return { printId, count };
    }),
  );
}
