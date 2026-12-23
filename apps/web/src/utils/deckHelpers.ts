import type { CardCatalogEntry, DeckCardEntry, Format } from "@open-poke-dojo/cards/client";
import { CARD_CATALOG, catalog } from "../services/catalog";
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

export function getDeckBreakdown(cards: DeckCardEntry[]): DeckBreakdown {
  const pokemonEntries: { card: CardCatalogEntry; count: number }[] = [];
  const trainerEntries: { card: CardCatalogEntry; count: number }[] = [];
  const energyEntries: { card: CardCatalogEntry; count: number }[] = [];
  let pokemon = 0;
  let trainer = 0;
  let energy = 0;

  for (const entry of cards) {
    const card = CARD_CATALOG[entry.printId];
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
  while (coverCards.length < 3) {
    const fallback = candidates[0] ?? Object.values(CARD_CATALOG)[0]!;
    coverCards.push(fallback);
  }

  return {
    total: pokemon + trainer + energy,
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
  const result = summarizeDeck(cards, (id) => CARD_CATALOG[id], standardRuleset, format);
  const reasons: string[] = [];
  if (result.missingCards.length) reasons.push("含当前目录不可用卡牌");
  if (result.totalCards !== 60) {
    reasons.push(`卡组需恰好 60 张（当前 ${result.totalCards} 张）`);
  }
  if (result.formatViolations.length > 0) {
    const names = result.formatViolations
      .slice(0, 3)
      .map((id) => CARD_CATALOG[id]?.name ?? `#${id}`)
      .join("、");
    const suffix = result.formatViolations.length > 3 ? " 等" : "";
    const onlyClassic =
      format === "standard" &&
      catalog?.formats.length === 2 &&
      catalog.formats.includes("expanded");
    reasons.push(
      onlyClassic
        ? `含仅限开放赛制卡牌（${names}${suffix}）`
        : `含${formatLabel(format)}不可用卡牌（${names}${suffix}）`,
    );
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
