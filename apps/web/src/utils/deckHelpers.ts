import { type CardCatalogEntry, type DeckCardEntry, type Format } from "@open-poke-dojo/cards";
import { CARD_CATALOG, standardPlayableContent } from "@open-poke-dojo/cards/verification";
import { standardRuleset, validateDeckForFormat } from "@open-poke-dojo/rules";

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
    const fallback = CARD_CATALOG[32003] ?? Object.values(CARD_CATALOG)[0]!;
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
  const result = validateDeckForFormat(cards, standardPlayableContent, standardRuleset, format);
  const reasons: string[] = [];
  if (result.totalCards !== 60) {
    reasons.push(`卡组需恰好 60 张（当前 ${result.totalCards} 张）`);
  }
  if (result.formatViolations.length > 0) {
    const names = result.formatViolations
      .slice(0, 3)
      .map((id) => CARD_CATALOG[id]?.name ?? `#${id}`)
      .join("、");
    reasons.push(
      format === "standard"
        ? `含仅限开放赛制卡牌（${names}${result.formatViolations.length > 3 ? " 等" : ""}）`
        : `含当前赛制不可用卡牌（${names}）`,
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
  return format === "standard" ? "标准赛制" : "开放赛制";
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
