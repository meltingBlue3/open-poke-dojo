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

const ENVIRONMENT_NAME = /^(补充包|强化包)(?:\s|$)/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

// Matches WishLab (serene-grace) formatEra.ts environment-shifting product rules.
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
  const slug = era.identifier
    .toLowerCase()
    .replaceAll("+", "-")
    .replace(/[^a-z0-9._-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  const primary = era.name.split(" / ")[0]!.trim();
  const short = `${era.commodityCodes[0]!} ${primary}`.slice(0, 24);
  return {
    id: `era-${slug}`.slice(0, 64),
    name: `${primary} (${era.identifier})`.slice(0, 64),
    shortName: short,
    eraId: era.identifier,
    startsOn: era.startsOn,
    ...(legalMarks?.length ? { legalMarks: [...legalMarks] } : {}),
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
