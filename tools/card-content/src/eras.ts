import { DatabaseSync } from "node:sqlite";
import type { FormatInfo } from "@open-poke-dojo/cards";

export interface WishLabEnvironmentProduct {
  commodityCode: string;
  name: string;
  parentName: string;
  salesDate: string | null;
  environmentOverride?: boolean | null;
}

export interface WishLabFormatEra {
  identifier: string;
  name: string;
  commodityCodes: string[];
  startsOn: string;
  endsBefore: string | null;
}

export interface CnStandardRegulationWindow {
  startsOn: string;
  endsBefore: string | null;
  legalMarks: readonly string[];
  basicEnergyCount: 8 | 9;
  toolsAreItems: boolean;
  evidenceUri: string;
  evidenceRevision: string;
}

const ENVIRONMENT_NAME = /^(补充包|强化包)(?:\s|$)/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

// Matches WishLab formatEra.ts environment-shifting product rules.
export const SPECIAL_ENVIRONMENT_COMMODITY_CODES: ReadonlySet<string> = new Set([
  "CSDC",
  "CSEC",
  "CSEC1",
  "CSEC2",
  "CSEC4",
  "CS4DaC",
  "CSVE1C1",
  "CSVE1C2",
]);

// Official Simplified Chinese Standard regulation timeline (pokemon.cn announcements).
export const CN_STANDARD_REGULATION_TIMELINE: readonly CnStandardRegulationWindow[] = Object.freeze(
  [
    {
      startsOn: "2022-10-28",
      endsBefore: "2023-05-19",
      legalMarks: ["A", "B", "C"],
      basicEnergyCount: 9,
      toolsAreItems: true,
      evidenceUri: "https://www.pokemon.cn/tcg/product/16260.html",
      evidenceRevision: "2023-05-08",
    },
    {
      startsOn: "2023-05-19",
      endsBefore: "2023-11-17",
      legalMarks: ["A", "B", "C", "D"],
      basicEnergyCount: 9,
      toolsAreItems: true,
      evidenceUri: "https://www.pokemon.cn/tcg/product/16260.html",
      evidenceRevision: "2023-05-08",
    },
    {
      startsOn: "2023-11-17",
      endsBefore: "2024-05-17",
      legalMarks: ["C", "D", "E"],
      basicEnergyCount: 9,
      toolsAreItems: true,
      evidenceUri: "https://www.pokemon.cn/tcg/other/17169.html",
      evidenceRevision: "2023-11-06",
    },
    {
      startsOn: "2024-05-17",
      endsBefore: "2024-06-18",
      legalMarks: ["C", "D", "E", "F"],
      basicEnergyCount: 9,
      toolsAreItems: true,
      evidenceUri: "https://www.pokemon.cn/tcg/other/17160.html",
      evidenceRevision: "2024-04-19",
    },
    {
      startsOn: "2024-06-18",
      endsBefore: "2025-01-17",
      legalMarks: ["D", "E", "F"],
      basicEnergyCount: 8,
      toolsAreItems: true,
      evidenceUri: "https://www.pokemon.cn/tcg/other/17158.html",
      evidenceRevision: "2024-05-19",
    },
    {
      startsOn: "2025-01-17",
      endsBefore: "2026-01-16",
      legalMarks: ["E", "F", "G"],
      basicEnergyCount: 8,
      toolsAreItems: false,
      evidenceUri: "https://www.pokemon.cn/tcg/other/17144.html",
      evidenceRevision: "2024-12-22",
    },
    {
      startsOn: "2026-01-16",
      endsBefore: "2026-07-16",
      legalMarks: ["F", "G", "H"],
      basicEnergyCount: 8,
      toolsAreItems: false,
      evidenceUri: "https://www.pokemon.cn/tcg/other/19843.html",
      evidenceRevision: "2025-12-07",
    },
    {
      startsOn: "2026-07-16",
      endsBefore: "2026-09-16",
      legalMarks: ["G", "H", "I"],
      basicEnergyCount: 8,
      toolsAreItems: false,
      evidenceUri: "https://www.pokemon.cn/tcg/other/22563.html",
      evidenceRevision: "2026-06-27",
    },
    {
      startsOn: "2026-09-16",
      endsBefore: null,
      legalMarks: ["G", "H", "I", "J"],
      basicEnergyCount: 8,
      toolsAreItems: false,
      evidenceUri: "https://www.pokemon.cn/tcg-rules-regulation",
      evidenceRevision: "2026-11-16",
    },
  ],
);

// Canonical WishLab FormatEra timeline snapshot.
export const KNOWN_WISHLAB_FORMAT_ERAS: readonly WishLabFormatEra[] = Object.freeze(
  (
    [
      ["2022-10-28", "CSM1aC+CSM1bC+CSM1cC", "横空出世 赫 / 横空出世 苍 / 横空出世 泽"],
      ["2022-12-16", "CSM1.5C", "对战精英"],
      ["2023-01-18", "CSM2aC+CSM2bC+CSM2cC", "交相辉映 沐 / 交相辉映 魁 / 交相辉映 唤"],
      ["2023-03-17", "CSM2.5C", "炫奇争胜"],
      ["2023-05-19", "CS1aC+CS1bC", "极巨争锋 雷 / 极巨争锋 焰"],
      ["2023-06-28", "CS1.5C", "极巨攻防"],
      ["2023-08-18", "CS2aC+CS2bC", "浓墨重彩 黎 / 浓墨重彩 靛"],
      ["2023-09-29", "CS2.5C", "璀璨反击"],
      ["2023-11-17", "CS3aC+CS3bC", "洪荒演武 茂 / 洪荒演武 激"],
      ["2023-12-08", "CSDC", "精灵球礼盒/超级球礼盒：皮卡丘传奇庆典"],
      ["2024-01-05", "CS3.5C", "怒炎灼天"],
      [
        "2024-01-19",
        "CSEC+CSEC1+CSEC2+CSEC4",
        "四方联结礼盒：超梦V-UNION / 四方联结礼盒：甲贺忍蛙V-UNION / 四方联结礼盒：苍响 V-UNION / 四方联结套装礼盒：莫鲁贝可",
      ],
      ["2024-03-01", "CS4aC+CS4bC", "九彩汇聚 朋 / 九彩汇聚 源"],
      ["2024-04-26", "CS4.5C", "终末炎舞"],
      ["2024-05-17", "CS4DaC", "起始卡组100"],
      ["2024-06-18", "CS5aC+CS5bC", "勇魅群星 魅 / 勇魅群星 勇"],
      ["2024-08-02", "CS5.5C", "暗影夺辉"],
      ["2024-09-20", "CS6aC+CS6bC", "碧海暗影 啸 / 碧海暗影 逐"],
      ["2024-11-15", "CS6.5C", "胜象星引"],
      ["2025-01-17", "CSV1C", "亘古开来"],
      ["2025-02-28", "CSVE1C1", "对战派对 共梦 上"],
      ["2025-03-21", "CSV2C", "奇迹启程"],
      ["2025-04-18", "CSVE1C2", "对战派对 共梦 下"],
      ["2025-05-16", "CSV3C", "无畏太晶"],
      ["2025-07-18", "CSV4C", "嘉奖回合"],
      ["2025-09-12", "CSV5C", "黑晶炽诚"],
      ["2025-11-07", "CSV6C", "真实玄虚"],
      ["2026-01-16", "CSV7C", "利刃猛醒"],
      ["2026-03-13", "CSV8C", "璀璨诡幻"],
      ["2026-05-15", "CSV9C", "星彩晶璃"],
      ["2026-06-12", "CSV9.5C", "太晶盛聚"],
      ["2026-07-16", "CSV10C", "共逐荣光"],
      ["2026-09-16", "30thC", "30周年庆典"],
      ["2026-11-06", "CSV10.5C+CSV10.6C", "黑雷奔流 / 白焰迸涌"],
    ] as const
  ).map(([startsOn, identifier, name], index, all) => ({
    identifier,
    name,
    commodityCodes: identifier.split("+"),
    startsOn,
    endsBefore: all[index + 1]?.[0] ?? null,
  })),
);

const KNOWN_ERA_BY_ID = new Map(KNOWN_WISHLAB_FORMAT_ERAS.map((era) => [era.identifier, era]));

export function cnStandardRegulationForDate(date: string): CnStandardRegulationWindow | null {
  if (!validDate(date)) return null;
  return (
    CN_STANDARD_REGULATION_TIMELINE.find(
      (w) => date >= w.startsOn && (w.endsBefore === null || date < w.endsBefore),
    ) ?? null
  );
}

export function eraSlugId(identifier: string): string {
  const slug = identifier
    .toLowerCase()
    .replaceAll("+", "-")
    .replace(/[^a-z0-9._-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return `era-${slug}`.slice(0, 64);
}

export interface AlignedFormatCheckInput {
  id: string;
  eraId?: string | undefined;
  startsOn?: string | undefined;
  legalMarks?: readonly string[] | undefined;
  toolsAreItems?: boolean | undefined;
  audience?: FormatInfo["audience"] | undefined;
}

export function validateAlignedFormatEra(format: AlignedFormatCheckInput): void {
  if (format.audience === "internal" || !format.eraId) return;
  const known = KNOWN_ERA_BY_ID.get(format.eraId);
  if (!known)
    throw Error(`UNALIGNED_FORMAT_ERA: ${format.id} uses non-WishLab eraId ${format.eraId}`);
  if (format.id.startsWith("era-") && format.id !== eraSlugId(known.identifier))
    throw Error(
      `UNALIGNED_FORMAT_ID: ${format.id} must be ${eraSlugId(known.identifier)} for eraId ${known.identifier}`,
    );
  if (format.startsOn !== known.startsOn)
    throw Error(
      `UNALIGNED_FORMAT_STARTS_ON: ${format.id} startsOn ${String(format.startsOn)} !== ${known.startsOn}`,
    );
  const reg = cnStandardRegulationForDate(known.startsOn);
  if (!reg) return;
  if (JSON.stringify(format.legalMarks ?? []) !== JSON.stringify(reg.legalMarks))
    throw Error(
      `UNALIGNED_LEGAL_MARKS: ${format.id} marks ${JSON.stringify(format.legalMarks)} !== ${JSON.stringify(reg.legalMarks)}`,
    );
  if (Boolean(format.toolsAreItems) !== reg.toolsAreItems)
    throw Error(
      `UNALIGNED_TOOLS_RULE: ${format.id} toolsAreItems ${String(Boolean(format.toolsAreItems))} !== ${String(reg.toolsAreItems)}`,
    );
}

function isEnvironmentShiftingProduct(input: WishLabEnvironmentProduct) {
  const automatic =
    ENVIRONMENT_NAME.test(input.parentName.trim()) ||
    SPECIAL_ENVIRONMENT_COMMODITY_CODES.has(input.commodityCode.trim());
  return input.environmentOverride ?? automatic;
}

function validDate(value: string | null): value is string {
  if (!value || !ISO_DATE.test(value)) return false;
  return new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function shortName(name: string) {
  return name.trim().replace(ENVIRONMENT_NAME, "").trim() || name.trim();
}

export function buildWishLabEras(
  products: readonly WishLabEnvironmentProduct[],
): WishLabFormatEra[] {
  const releases = products.filter(
    (product) => validDate(product.salesDate) && isEnvironmentShiftingProduct(product),
  );
  const byDate = new Map<string, WishLabEnvironmentProduct[]>();
  for (const product of releases) {
    const date = product.salesDate!;
    const group = byDate.get(date) ?? [];
    group.push(product);
    byDate.set(date, group);
  }
  const dates = [...byDate.keys()].sort();
  return dates.map((startsOn, index) => {
    const productsOnDate = [...byDate.get(startsOn)!].sort((left, right) =>
      left.commodityCode.localeCompare(right.commodityCode),
    );
    const commodityCodes = [...new Set(productsOnDate.map((p) => p.commodityCode))];
    const names = [...new Set(productsOnDate.map((p) => shortName(p.name)))];
    return {
      identifier: commodityCodes.join("+"),
      name: names.join(" / "),
      commodityCodes,
      startsOn,
      endsBefore: dates[index + 1] ?? null,
    };
  });
}

export function eraToFormatInfo(era: WishLabFormatEra, legalMarks?: string[]): FormatInfo {
  const primary = era.name.split(" / ")[0]!.trim();
  const short = `${era.commodityCodes[0]!} ${primary}`.slice(0, 24);
  const regulation = cnStandardRegulationForDate(era.startsOn);
  const marks = legalMarks?.length
    ? [...legalMarks]
    : regulation
      ? [...regulation.legalMarks]
      : undefined;
  return {
    id: eraSlugId(era.identifier),
    name: `${primary} (${era.identifier})`.slice(0, 64),
    shortName: short,
    eraId: era.identifier,
    startsOn: era.startsOn,
    ...(marks?.length ? { legalMarks: marks } : {}),
    ...(regulation?.toolsAreItems ? { toolsAreItems: true } : {}),
  };
}

interface ProductRow {
  commodityCode: string;
  name: string;
  parentName: string;
  salesDate: string | null;
  environmentOverride: number | null;
}

export function listWishLabEras(sqlitePath: string): WishLabFormatEra[] {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const schemaReady = db
      .prepare(
        `
        SELECT 1
        FROM sqlite_master
        WHERE type = 'table' AND name IN ('commodity_parents', 'commodity_products')
        GROUP BY type
        HAVING COUNT(*) = 2
      `,
      )
      .get();
    if (!schemaReady)
      throw Error("Source SQLite lacks WishLab commodity_parents/commodity_products");
    const rows = db
      .prepare(
        `
        SELECT p.commodity_code AS commodityCode,
               p.name AS name,
               parent.name AS parentName,
               p.sales_date AS salesDate,
               p.environment_override AS environmentOverride
        FROM commodity_products p
        JOIN commodity_parents parent ON parent.id = p.parent_id
        ORDER BY p.sales_date, p.commodity_code
      `,
      )
      .all() as unknown as ProductRow[];
    return buildWishLabEras(
      rows.map((row) => ({
        ...row,
        environmentOverride:
          row.environmentOverride === null ? null : row.environmentOverride === 1,
      })),
    );
  } finally {
    db.close();
  }
}
