import { comparePrintId } from "./print-id.js";
import type { CardCatalogEntry, Format } from "./catalog-types.js";
import type { DeckCardEntry } from "./decks.js";

export type ImportFace = Pick<
  CardCatalogEntry,
  | "printId"
  | "name"
  | "formats"
  | "category"
  | "setCode"
  | "collectorNumber"
  | "productAliases"
  | "gameplayId"
  | "attribute"
  | "basic"
>;

export class DeckListError extends Error {}

export function isDeckList(code: string) {
  const first = code.trim().split(/[\r\n]/u, 1)[0]!;
  if (first.startsWith("#")) return true;
  if (/^\d+\s*x\s*\d+\s*[,;]?/iu.test(first)) return false;
  return /^\d+\s/u.test(first);
}

const normalize = (value: string) => value.trim().replace(/\s+/gu, " ");
const numberPart = (value: string) => value.split("/")[0]!.replace(/^0+(?=\d)/u, "");

const BASIC_ENERGY_FALLBACKS: Readonly<Record<string, { name: string; attribute: number }>> = {
  GRA: { name: "基本草能量", attribute: 1 },
  FIR: { name: "基本火能量", attribute: 2 },
  WAT: { name: "基本水能量", attribute: 3 },
  LIG: { name: "基本雷能量", attribute: 4 },
  PSY: { name: "基本超能量", attribute: 5 },
  FIG: { name: "基本斗能量", attribute: 6 },
  DAR: { name: "基本恶能量", attribute: 7 },
  MET: { name: "基本钢能量", attribute: 8 },
};

export function parseDeckList(code: string, catalog: Record<string, ImportFace>, format: Format) {
  return createDeckListParser(Object.values(catalog), format)(code);
}

/** Build only from admitted metadata belonging to a single practice profile. */
export function createDeckListParser(catalog: Iterable<ImportFace>, format: Format) {
  const names = new Map<string, ImportFace[]>();
  for (const face of catalog) {
    if (!face.formats.includes(format)) continue;
    const key = normalize(face.name),
      group = names.get(key);
    if (group) group.push(face);
    else names.set(key, [face]);
  }
  return (code: string) => resolveList(code, names);
}

function resolveList(code: string, names: ReadonlyMap<string, ImportFace[]>) {
  if (code.length > 8192) throw new DeckListError("卡表过长");
  const entries = new Map<string, DeckCardEntry>();
  const substitutions = new Set<string>();
  let total = 0;
  for (const [index, raw] of code.split(/\r\n?|\n/u).entries()) {
    const line = normalize(raw);
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(" ");
    const qty = parts.shift()!;
    const number = parts.pop();
    const set = parts.pop();
    const name = parts.join(" ");
    const prefix = "第" + (index + 1) + "行";
    if (!name || !set || !number || !/^[1-9]\d*$/u.test(qty))
      throw new DeckListError(prefix + "请填写「数量 卡名 系列 编号」");
    const count = Number(qty);
    total += count;
    if (total > 60) throw new DeckListError(prefix + "累计超过 60 张");
    const matches = matchingPrints(names.get(name) ?? [], name, set, number, substitutions);
    if (!matches.length) throw new DeckListError(prefix + "在当前卡池或赛制中找不到对应印刷");
    if (new Set(matches.map((card) => card.gameplayId)).size !== 1)
      throw new DeckListError(prefix + "对应多张不同卡牌，请核对编号");
    const { printId } = matches.reduce((a, b) =>
      comparePrintId(a.printId, b.printId) < 0 ? a : b,
    );
    entries.set(printId, { printId, count: (entries.get(printId)?.count ?? 0) + count });
  }
  if (!total) throw new DeckListError("请粘贴卡表正文，不能只填写卡组 ID");
  return { cards: [...entries.values()], substitutions: [...substitutions] };
}

function matchingPrints(
  sameName: ImportFace[],
  name: string,
  set: string,
  number: string,
  substitutions: Set<string>,
) {
  let matches = sameName.filter(
    (card) =>
      (card.setCode === set || card.productAliases?.includes(set)) &&
      (number.includes("/")
        ? card.collectorNumber === number
        : numberPart(card.collectorNumber) === numberPart(number)),
  );
  // The frozen CN source lacks CSVE1C. Substitute a verified identical basic energy print in the active format.
  const basicFallback = set === "CSVE1C" ? BASIC_ENERGY_FALLBACKS[number] : undefined;
  if (!matches.length && basicFallback && name === basicFallback.name) {
    const sameBasic = sameName.filter(
      (card) =>
        card.category === "energy" && card.basic && card.attribute === basicFallback.attribute,
    );
    const preferred = sameBasic.filter(
      (card) => card.setCode === "30thDC" && card.collectorNumber === number,
    );
    matches = preferred.length ? preferred : sameBasic;
    if (matches.length) {
      const chosen = matches.reduce((a, b) => (comparePrintId(a.printId, b.printId) < 0 ? a : b));
      substitutions.add(
        `${name} CSVE1C ${number} 将使用 ${chosen.setCode} ${chosen.collectorNumber}`,
      );
    }
  }
  return matches;
}
