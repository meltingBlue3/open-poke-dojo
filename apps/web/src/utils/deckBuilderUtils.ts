import type { CardCatalogEntry, DeckCardEntry, Format } from "@open-poke-dojo/cards/client";
import type { PublicCardFaces, PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { cardsForFormat, catalog } from "../services/catalog";

export const MAX_DECK_NAME_LENGTH = 64;
export const POKEMON_ATTR_CODES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11] as const;

export type DeckSortMode = "structure" | "hp" | "count" | "name";

export interface AddCardCheck {
  allowed: boolean;
  reason?: string;
  limitKind?: "deck_full" | "copy_limit" | "radiant" | "ace_spec" | "prism_star";
}

export interface GroupedDeckEntry {
  printId: number;
  count: number;
  card: CardCatalogEntry;
}

export interface DeckSectionGroup {
  id: "pokemon" | "trainer" | "energy";
  label: string;
  total: number;
  entries: GroupedDeckEntry[];
}

export interface GroupedDeckView {
  unavailable: DeckCardEntry[];
  sections: DeckSectionGroup[];
}

const STAGE_ORDER: Record<string, number> = {
  basic: 0,
  stage1: 1,
  stage2: 2,
  vmax: 3,
  vstar: 4,
  vunion: 5,
};

const SUBTYPE_ORDER: Record<string, number> = {
  supporter: 0,
  item: 1,
  pokemon_tool: 2,
  stadium: 3,
};

export function isPublicFormat(id: Format, manifest = catalog): boolean {
  return manifest?.formatMeta?.[id]?.audience !== "internal";
}

export function publicFormats(manifest = catalog): Format[] {
  if (!manifest?.formats?.length) return [];
  const visible = manifest.formats.filter((id) => isPublicFormat(id, manifest));
  return visible.length > 0 ? visible : [...manifest.formats];
}

export function defaultPublicFormat(manifest = catalog): Format {
  return publicFormats(manifest)[0] ?? manifest.formats[0]!;
}

export function sanitizeDeckName(raw: string, fallback = "新建卡组"): string {
  const trimmed = raw.trim().slice(0, MAX_DECK_NAME_LENGTH).trim();
  return trimmed || fallback;
}

export function buildDuplicateDeckName(sourceName: string): string {
  const suffix = " (副本)";
  const trimmed = sourceName.trim() || "新建卡组";
  const maxBase = MAX_DECK_NAME_LENGTH - suffix.length;
  const base = trimmed.length > maxBase ? trimmed.slice(0, maxBase).trimEnd() : trimmed;
  return `${base}${suffix}`;
}

export function isUnlimitedBasicEnergy(
  card: Pick<CardCatalogEntry, "category" | "basic" | "ruleTags">,
): boolean {
  return (
    card.category === "energy" && Boolean(card.basic) && !card.ruleTags?.includes("prism_star")
  );
}

/**
 * Checks whether adding `delta` copies (default 1) of `candidate` complies with
 * PTCG deck construction limits (60 total, 4 same-name, 1 Radiant, 1 ACE SPEC, 1 Prism Star per name).
 */
export function checkCanAddCard(
  cards: readonly DeckCardEntry[],
  candidate: CardCatalogEntry,
  faces: PublicCardFaces,
  delta = 1,
): AddCardCheck {
  if (delta <= 0) return { allowed: true };
  const total = cards.reduce((sum, entry) => sum + entry.count, 0);
  if (total + delta > 60) {
    return { allowed: false, limitKind: "deck_full", reason: "卡组已满 60 张" };
  }
  if (isUnlimitedBasicEnergy(candidate)) {
    return { allowed: true };
  }

  let sameNameCount = 0;
  let radiantCount = 0;
  let aceSpecCount = 0;
  for (const entry of cards) {
    const face = faces[entry.printId];
    if (!face) continue;
    if (face.name === candidate.name) sameNameCount += entry.count;
    if (face.ruleTags?.includes("radiant")) radiantCount += entry.count;
    if (face.ruleTags?.includes("ace_spec")) aceSpecCount += entry.count;
  }

  const tags = candidate.ruleTags ?? [];
  if (tags.includes("radiant") && radiantCount + delta > 1) {
    return { allowed: false, limitKind: "radiant", reason: "光辉宝可梦全卡组最多放入 1 张" };
  }
  if (tags.includes("ace_spec") && aceSpecCount + delta > 1) {
    return { allowed: false, limitKind: "ace_spec", reason: "ACE SPEC 卡牌全卡组最多放入 1 张" };
  }
  if (tags.includes("prism_star") && sameNameCount + delta > 1) {
    return {
      allowed: false,
      limitKind: "prism_star",
      reason: `棱镜之星「${candidate.name}」最多放入 1 张`,
    };
  }
  if (sameNameCount + delta > 4) {
    return {
      allowed: false,
      limitKind: "copy_limit",
      reason: `「${candidate.name}」已达同名 4 张上限`,
    };
  }
  return { allowed: true };
}

/**
 * Fast synchronous check for catalog browse rows before the full face is fetched.
 * Uses cached face when loaded; otherwise falls back to same-name count against loaded deck faces.
 */
export function checkCatalogRowAddable(
  cards: readonly DeckCardEntry[],
  row: Pick<PublicCatalogBrowseRow, "printId" | "name" | "category">,
  faces: PublicCardFaces,
): AddCardCheck {
  const loadedFace = faces[row.printId];
  if (loadedFace) return checkCanAddCard(cards, loadedFace, faces, 1);

  const total = cards.reduce((sum, entry) => sum + entry.count, 0);
  if (total >= 60) {
    return { allowed: false, limitKind: "deck_full", reason: "卡组已满 60 张" };
  }

  let sameNameCount = 0;
  let seenBasicEnergy = false;
  let seenPrism = false;
  for (const entry of cards) {
    const face = faces[entry.printId];
    if (!face || face.name !== row.name) continue;
    sameNameCount += entry.count;
    if (isUnlimitedBasicEnergy(face)) seenBasicEnergy = true;
    if (face.ruleTags?.includes("prism_star")) seenPrism = true;
  }
  if (seenBasicEnergy) return { allowed: true };
  if (seenPrism && sameNameCount >= 1) {
    return {
      allowed: false,
      limitKind: "prism_star",
      reason: `棱镜之星「${row.name}」最多放入 1 张`,
    };
  }
  if (row.category !== "energy" && sameNameCount >= 4) {
    return {
      allowed: false,
      limitKind: "copy_limit",
      reason: `「${row.name}」已达同名 4 张上限`,
    };
  }
  return { allowed: true };
}

/**
 * Computes in-place updated deck cards array without moving the edited print to the end.
 */
export function applyCardQuantityChange(
  cards: readonly DeckCardEntry[],
  printId: number,
  nextCount: number,
): DeckCardEntry[] {
  const clamped = Math.max(0, Math.min(60, Math.floor(nextCount)));
  const exists = cards.some((entry) => entry.printId === printId);
  if (clamped === 0) {
    return cards.filter((entry) => entry.printId !== printId);
  }
  if (exists) {
    return cards.map((entry) => (entry.printId === printId ? { ...entry, count: clamped } : entry));
  }
  return [...cards, { printId, count: clamped }];
}

export function getDeckCardViolations(
  cards: readonly DeckCardEntry[],
  format: Format,
  legality: {
    missingCards: readonly number[];
    formatViolations: readonly number[];
    copyViolations: readonly string[];
    radiantViolations: readonly number[];
    aceSpecViolations: readonly number[];
    prismStarViolations: readonly string[];
  },
): Map<number, string[]> {
  const faces = cardsForFormat(format);
  const map = new Map<number, string[]>();
  const addTag = (printId: number, label: string) => {
    const existing = map.get(printId) ?? [];
    if (!existing.includes(label)) existing.push(label);
    map.set(printId, existing);
  };

  const unavailable = new Set([...legality.missingCards, ...legality.formatViolations]);
  const copyNames = new Set(legality.copyViolations);
  const prismNames = new Set(legality.prismStarViolations);
  const radiants = new Set(legality.radiantViolations);
  const aces = new Set(legality.aceSpecViolations);

  for (const { printId } of cards) {
    if (unavailable.has(printId)) addTag(printId, "赛制不可用");
    const face = faces[printId];
    if (!face) continue;
    if (copyNames.has(face.name)) addTag(printId, "超4张上限");
    if (radiants.has(printId)) addTag(printId, "光辉限1");
    if (aces.has(printId)) addTag(printId, "ACE限1");
    if (prismNames.has(face.name)) addTag(printId, "棱镜限1");
  }
  return map;
}

/**
 * One-click guided fix that trims copy/Radiant/ACE SPEC/Prism Star overflows down to legal caps.
 */
export function trimExcessDeckCards(
  cards: readonly DeckCardEntry[],
  format: Format,
): DeckCardEntry[] {
  const faces = cardsForFormat(format);
  const nameUsed = new Map<string, number>();
  let radiantUsed = 0;
  let aceUsed = 0;
  const next: DeckCardEntry[] = [];

  for (const entry of cards) {
    const face = faces[entry.printId];
    if (!face) {
      next.push({ ...entry });
      continue;
    }
    if (isUnlimitedBasicEnergy(face)) {
      next.push({ ...entry });
      continue;
    }
    let allowed = entry.count;
    const tags = face.ruleTags ?? [];
    if (tags.includes("radiant")) {
      allowed = Math.min(allowed, Math.max(0, 1 - radiantUsed));
    }
    if (tags.includes("ace_spec")) {
      allowed = Math.min(allowed, Math.max(0, 1 - aceUsed));
    }
    const perNameCap = tags.includes("prism_star") ? 1 : 4;
    const prevName = nameUsed.get(face.name) ?? 0;
    allowed = Math.min(allowed, Math.max(0, perNameCap - prevName));
    if (allowed > 0) {
      next.push({ printId: entry.printId, count: allowed });
      nameUsed.set(face.name, prevName + allowed);
      if (tags.includes("radiant")) radiantUsed += allowed;
      if (tags.includes("ace_spec")) aceUsed += allowed;
    }
  }
  return next;
}

function compareByName(a: GroupedDeckEntry, b: GroupedDeckEntry): number {
  return a.card.name.localeCompare(b.card.name, "zh-CN") || a.printId - b.printId;
}

function comparePokemonStructure(a: GroupedDeckEntry, b: GroupedDeckEntry): number {
  const stageA = STAGE_ORDER[a.card.stage ?? "basic"] ?? 9;
  const stageB = STAGE_ORDER[b.card.stage ?? "basic"] ?? 9;
  return stageA - stageB || (b.card.hp ?? 0) - (a.card.hp ?? 0) || compareByName(a, b);
}

function compareTrainerStructure(a: GroupedDeckEntry, b: GroupedDeckEntry): number {
  const subA = SUBTYPE_ORDER[a.card.subtype ?? ""] ?? 9;
  const subB = SUBTYPE_ORDER[b.card.subtype ?? ""] ?? 9;
  return subA - subB || compareByName(a, b);
}

function compareEnergyStructure(a: GroupedDeckEntry, b: GroupedDeckEntry): number {
  const basicA = a.card.basic ? 1 : 0;
  const basicB = b.card.basic ? 1 : 0;
  return (
    basicA - basicB || (a.card.attribute ?? 99) - (b.card.attribute ?? 99) || compareByName(a, b)
  );
}

function compareByStructure(
  a: GroupedDeckEntry,
  b: GroupedDeckEntry,
  section: "pokemon" | "trainer" | "energy",
): number {
  if (section === "pokemon") return comparePokemonStructure(a, b);
  if (section === "trainer") return compareTrainerStructure(a, b);
  return compareEnergyStructure(a, b);
}

function compareEntries(
  a: GroupedDeckEntry,
  b: GroupedDeckEntry,
  sortMode: DeckSortMode,
  section: "pokemon" | "trainer" | "energy",
): number {
  if (sortMode === "count") return b.count - a.count || compareByName(a, b);
  if (sortMode === "name") return compareByName(a, b);
  if (sortMode === "hp") return (b.card.hp ?? -1) - (a.card.hp ?? -1) || compareByName(a, b);
  return compareByStructure(a, b, section);
}

export function groupAndSortDeckEntries(
  cards: readonly DeckCardEntry[],
  format: Format,
  sortMode: DeckSortMode = "structure",
): GroupedDeckView {
  const faces = cardsForFormat(format);
  const unavailable: DeckCardEntry[] = [];
  const pokemon: GroupedDeckEntry[] = [];
  const trainer: GroupedDeckEntry[] = [];
  const energy: GroupedDeckEntry[] = [];

  for (const entry of cards) {
    const card = faces[entry.printId];
    if (!card) {
      unavailable.push(entry);
      continue;
    }
    const item: GroupedDeckEntry = { printId: entry.printId, count: entry.count, card };
    if (card.category === "pokemon") pokemon.push(item);
    else if (card.category === "trainer") trainer.push(item);
    else energy.push(item);
  }

  pokemon.sort((a, b) => compareEntries(a, b, sortMode, "pokemon"));
  trainer.sort((a, b) => compareEntries(a, b, sortMode, "trainer"));
  energy.sort((a, b) => compareEntries(a, b, sortMode, "energy"));

  const sections: DeckSectionGroup[] = [
    {
      id: "pokemon",
      label: "宝可梦",
      total: pokemon.reduce((sum, e) => sum + e.count, 0),
      entries: pokemon,
    },
    {
      id: "trainer",
      label: "训练家",
      total: trainer.reduce((sum, e) => sum + e.count, 0),
      entries: trainer,
    },
    {
      id: "energy",
      label: "能量",
      total: energy.reduce((sum, e) => sum + e.count, 0),
      entries: energy,
    },
  ];
  return { unavailable, sections };
}

/**
 * Formats a deck into a human-readable, round-trip importable text card list
 * compatible with `@open-poke-dojo/cards` `parseDeckList`.
 */
export function formatDeckListText(cards: readonly DeckCardEntry[], format: Format): string {
  const grouped = groupAndSortDeckEntries(cards, format, "structure");
  const lines: string[] = [];
  for (const section of grouped.sections) {
    if (section.entries.length === 0) continue;
    if (lines.length > 0) lines.push("");
    lines.push(`# ${section.label} (${section.total})`);
    for (const { count, card } of section.entries) {
      lines.push(`${count} ${card.name} ${card.setCode} ${card.collectorNumber}`);
    }
  }
  return lines.join("\n");
}

export function trainerSubtypeLabel(subtype?: string): string {
  switch (subtype) {
    case "supporter":
      return "支援者";
    case "item":
      return "物品";
    case "pokemon_tool":
      return "道具";
    case "stadium":
      return "竞技场";
    default:
      return "训练家";
  }
}

export function pokemonStageLabel(stage?: string): string {
  switch (stage) {
    case "basic":
      return "基础";
    case "stage1":
      return "1阶";
    case "stage2":
      return "2阶";
    case "vstar":
      return "VSTAR";
    case "vmax":
      return "VMAX";
    case "vunion":
      return "V-UNION";
    default:
      return "宝可梦";
  }
}
