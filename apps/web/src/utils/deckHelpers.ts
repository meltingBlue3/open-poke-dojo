import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import type { CardCatalogEntry, DeckCardEntry, Format } from "@open-poke-dojo/cards/client";
import { cardsForFormat, catalog } from "../services/catalog";
import { standardRuleset, summarizeDeck } from "@open-poke-dojo/rules";

export interface DeckBreakdown {
  total: number;
  pokemon: number;
  trainer: number;
  energy: number;
  pokemonEntries: { card: CardCatalogEntry; count: number }[];
  trainerEntries: { card: CardCatalogEntry; count: number }[];
  energyEntries: { card: CardCatalogEntry; count: number }[];
  coverCards: CardCatalogEntry[];
}

/** Request only these physical print coordinates; never infer identity from name or set. */
export function deckPrintIds(cards: readonly DeckCardEntry[]) {
  return cards.map(({ printId }) => printId);
}

export function getDeckBreakdown(cards: DeckCardEntry[], format: Format): DeckBreakdown {
  const pokemonEntries: { card: CardCatalogEntry; count: number }[] = [];
  const trainerEntries: { card: CardCatalogEntry; count: number }[] = [];
  const energyEntries: { card: CardCatalogEntry; count: number }[] = [];
  let pokemon = 0;
  let trainer = 0;
  let energy = 0;

  const faces = cardsForFormat(format);
  for (const entry of cards) {
    const card = faces[entry.printId];
    if (!card) continue;
    if (card.category === "pokemon") {
      pokemon += entry.count;
      pokemonEntries.push({ card, count: entry.count });
    } else if (card.category === "trainer") {
      trainer += entry.count;
      trainerEntries.push({ card, count: entry.count });
    } else {
      energy += entry.count;
      energyEntries.push({ card, count: entry.count });
    }
  }

  pokemonEntries.sort((a, b) => (b.card.hp ?? 0) - (a.card.hp ?? 0));
  trainerEntries.sort((a, b) => b.count - a.count);
  energyEntries.sort((a, b) => b.count - a.count);

  const candidates = [
    ...pokemonEntries.map((e) => e.card),
    ...trainerEntries.map((e) => e.card),
    ...energyEntries.map((e) => e.card),
  ];
  const coverCards: CardCatalogEntry[] = [];
  for (const card of candidates) {
    if (!coverCards.some((c) => c.printId === card.printId)) {
      coverCards.push(card);
    }
    if (coverCards.length === 3) break;
  }
  while (coverCards.length > 0 && coverCards.length < 3) {
    const fallback = candidates[0]!;
    coverCards.push(fallback);
  }

  return {
    total: cards.reduce((sum, entry) => sum + entry.count, 0),
    pokemon,
    trainer,
    energy,
    pokemonEntries,
    trainerEntries,
    energyEntries,
    coverCards,
  };
}

export function checkDeckLegality(cards: DeckCardEntry[], format: Format) {
  const faces = cardsForFormat(format);
  const result = summarizeDeck(cards, (id) => faces[id], standardRuleset, format);
  // Compare membership only; never borrow another format's effective face for validation.
  const unavailable = result.missingCards.filter((id) =>
    catalog.formats.some((candidate) => !!cardsForFormat(candidate)[id]),
  );
  result.formatViolations.push(...unavailable);
  result.missingCards = result.missingCards.filter((id) => !unavailable.includes(id));
  const reasons: string[] = [];
  const unavailableIds = [...new Set([...result.missingCards, ...result.formatViolations])].sort(
    comparePrintId,
  );
  if (unavailableIds.length) {
    const names = unavailableIds
      .slice(0, 3)
      .map((id) => faces[id]?.name ?? `#${id}`)
      .join("、");
    reasons.push(
      `含${formatLabel(format)}不可用卡牌（${names}${unavailableIds.length > 3 ? " 等" : ""}）`,
    );
  }
  if (result.totalCards !== 60) {
    reasons.push(`卡组需恰好 60 张（当前 ${result.totalCards} 张）`);
  }
  if (result.copyViolations.length > 0) {
    reasons.push(`同名卡牌超过 4 张上限：${[...new Set(result.copyViolations)].join("、")}`);
  }
  if (result.radiantViolations.length > 0) {
    reasons.push("光辉宝可梦最多放入 1 张");
  }
  if (result.aceSpecViolations.length > 0) {
    reasons.push("ACE SPEC 卡牌最多放入 1 张");
  }
  if (result.prismStarViolations.length > 0) {
    reasons.push("棱镜之星同名卡牌最多放入 1 张");
  }
  if (result.noOrdinaryBasic) {
    reasons.push("卡组至少需包含 1 张基础宝可梦");
  }
  return {
    ...result,
    reasons,
  };
}

export function checkDeckForPlay(deck: { cards: DeckCardEntry[]; format: Format }, format: Format) {
  const result = checkDeckLegality(deck.cards, deck.format);
  return deck.format === format
    ? result
    : {
        ...result,
        legal: false,
        reasons: [`卡组赛制为${formatLabel(deck.format)}，请使用${formatLabel(format)}卡组`],
      };
}

export function formatLabel(format: Format): string {
  const meta = catalog?.formatMeta?.[format];
  if (meta?.name) return meta.name;
  if (format === "standard") return "标准赛制";
  if (format === "expanded") return "开放赛制";
  return format;
}

export function formatShortLabel(format: Format): string {
  const meta = catalog?.formatMeta?.[format];
  if (meta?.shortName) return meta.shortName;
  return formatLabel(format).replace(/赛制$/u, "");
}

export function modeLabel(mode: string): string {
  switch (mode) {
    case "online_matchmaking":
      return "在线匹配";
    case "solo_mirror":
      return "双边试牌";
    case "ai_practice":
      return "AI 练习";
    case "friend_room":
      return "好友房";
    default:
      return mode;
  }
}
