import { CARD_CATALOG } from "./catalog.js";
import type { Format } from "@open-poke-dojo/cards";
import { checked, type DeckCardEntry, type PresetDeck } from "@open-poke-dojo/cards";
function preset(
  id: string,
  name: string,
  format: Format,
  energy: string,
  ids: string[],
  singles: string[] = [],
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
    "cn:2",
    [
      "cn:32001",
      "cn:32002",
      "cn:32003",
      "cn:209",
      "cn:30008",
      "cn:881",
      "cn:32007",
      "cn:9001",
      "cn:9002",
      "cn:31031",
      "cn:30021",
    ],
    ["cn:11005"],
  ),
  preset("deck-gardevoir-ex", "沙奈朵 ex 精神拥抱", "standard", "cn:5", [
    "cn:32004",
    "cn:31029",
    "cn:12713",
    "cn:16275",
    "cn:881",
    "cn:9001",
    "cn:9002",
    "cn:30021",
    "cn:32007",
    "cn:31031",
  ]),
  preset("deck-iron-thorns-ex", "铁荆棘 ex 未来压制", "standard", "cn:4", [
    "cn:16257",
    "cn:30009",
    "cn:9181",
    "cn:14368",
    "cn:11000",
    "cn:11005",
    "cn:881",
    "cn:9001",
    "cn:9002",
    "cn:31031",
    "cn:32007",
  ]),
  {
    ...preset(
      "deck-porygon-reversal",
      "多边兽乙型 · 逆转奇袭",
      "expanded",
      "cn:8",
      [
        "cn:30006",
        "cn:30007",
        "cn:212",
        "cn:30003",
        "cn:30004",
        "cn:12786",
        "cn:2542",
        "cn:881",
        "cn:9001",
        "cn:9002",
        "cn:31031",
      ],
      ["cn:30016", "cn:30018"],
    ),
    accentHex: "#9299A3",
  },
];
export function exportDeckCode(cards: DeckCardEntry[]) {
  if (cards.some(({ printId }) => !Object.hasOwn(CARD_CATALOG, printId)))
    throw Error("unknown verification print");
  return (
    "OPD1-" +
    checked(cards)
      .map((c) => c.printId.slice(3) + "x" + c.count)
      .join("-")
  );
}
export function parseDeckCode(code: string) {
  if (code.trim() === "OPD1-") return [];
  const [version, ...parts] = code.trim().split("-");
  if (version !== "OPD1" || !parts.length || parts.length > 60) throw Error("invalid deck code");
  return checked(
    parts.map((part) => {
      if (!/^[1-9]\d*x[1-9]\d?$/.test(part)) throw Error("invalid entry");
      const [legacyId, quantity] = part.split("x");
      const printId = "cn:" + legacyId;
      const count = Number(quantity);
      if (!Object.hasOwn(CARD_CATALOG, printId) || count > 60)
        throw Error("invalid print or count");
      return { printId, count };
    }),
  );
}
