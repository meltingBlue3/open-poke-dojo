import { createHash } from "node:crypto";
import type {
  CatalogPrintSummary,
  PublicCatalogBrowseRow,
  PublicCatalogLookup,
  PublicCatalogPage,
} from "@open-poke-dojo/protocol";
import { FormatSchema } from "@open-poke-dojo/protocol";
import type { CardCatalogEntry } from "@open-poke-dojo/cards";
import { z } from "zod";
import { requireProfile, type ContentProvider } from "../content.js";
import { fail } from "../sessions/failure.js";
import type { CatalogIndexInput } from "./index-file.js";
export { parseBrowseIndex, readBrowseIndexBytes, type CatalogIndexInput } from "./index-file.js";

export const catalogHash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const pinned = z
  .string()
  .regex(/^[a-f0-9]{64}$/u)
  .optional();
const searchQuery = z.strictObject({
  q: z.string().max(160).optional(),
  category: z.enum(["all", "pokemon", "trainer", "energy", "unknown"]).default("all"),
  attributes: z
    .string()
    .min(1)
    .max(32)
    .regex(/^(?:[1-9]|1[01])(?:,(?:[1-9]|1[01])){0,10}$/u)
    .optional(),
  availability: z.enum(["all", "playable", "catalog_only"]).default("playable"),
  limit: z
    .string()
    .regex(/^[1-9][0-9]?$/u)
    .transform(Number)
    .pipe(z.number().max(64))
    .default("48"),
  cursor: z.string().max(96).optional(),
  browseRevision: pinned,
});
const lookupQuery = z.strictObject({
  ids: z
    .string()
    .min(1)
    .max(1100)
    .regex(/^[1-9]\d{0,15}(?:,[1-9]\d{0,15}){0,63}$/u),
  browseRevision: pinned,
});
const fold = (s: string) => s.normalize("NFKC").trim().toLowerCase();
type Appearance = Partial<Pick<CardCatalogEntry, "artPrintId" | "accentHex" | "showcaseOrder">>;
type Indexed = { row: CatalogPrintSummary & Appearance; index: string };
const order = { pokemon: 0, trainer: 1, energy: 2, unknown: 3 };
const indexed = (row: Indexed["row"]): Indexed => ({
  row,
  index: fold([row.name, row.printId, row.setCode, row.collectorNumber].join(" ")),
});
const selection = (provider: ContentProvider, format: string) =>
  requireProfile(provider, FormatSchema.parse(format));

/** Immutable discovery metadata has no path into match/deck authority. */
export function createBrowseCatalog(provider: ContentProvider, input?: CatalogIndexInput) {
  const { catalogNamespace, contentVersion } = provider.catalog;
  const scope = { catalogNamespace, contentVersion };
  const browseRevision = catalogHash([
    "browse-v1",
    scope,
    provider.digest,
    input?.revision ?? null,
  ]);
  const formatRevisions = Object.fromEntries(
    provider.catalog.formats.map((f) => [f, catalogHash(["format-v1", scope, provider.digest, f])]),
  );
  const manifest = { ...provider.catalog, browseRevision, formatRevisions };
  const forFormat = (format: string) => ({
    ...scope,
    format,
    browseRevision,
    formatRevision: formatRevisions[format]!,
  });
  function check(rev: string | undefined) {
    if (rev !== undefined && rev !== browseRevision) fail(409);
  }
  // Index once, share rows across formats, never expand the cartesian print × format table.
  // Only storage/display fields enter the index. No richer face is requested on package providers.
  const byId = new Map<number, Indexed["row"]>();
  for (const row of input?.prints ?? []) byId.set(row.printId, row);
  // A physical print has one identity across release and discovery. Looking up a
  // compact summary never expands format faces, or confers gameplay on missing IDs.
  const admitted = new Set<number>();
  for (const profile of Object.values(provider.profiles))
    for (const value of Object.keys(profile.content.prints)) {
      const id = Number(value);
      if (admitted.has(id)) continue;
      const summary = profile.summary?.(id);
      const meta = profile.summary ? summary : profile.catalog[id];
      if (!meta) throw Error("MISSING_CATALOG_SUMMARY");
      const src = byId.get(id);
      // A fallback such as "CN" is suitable for display/import, never identity evidence.
      const printed = summary?.printed ?? meta;
      if (
        src &&
        ((src.setCode !== null && printed.setCode !== null && src.setCode !== printed.setCode) ||
          (src.collectorNumber !== null &&
            printed.collectorNumber !== null &&
            src.collectorNumber !== printed.collectorNumber))
      )
        throw Error("BROWSE_PRINT_IDENTITY_MISMATCH");
      admitted.add(id);
      byId.set(id, {
        printId: id,
        name: src?.name ?? meta.name,
        category: src?.category ?? meta.category,
        attribute: src?.attribute ?? meta.attribute ?? null,
        setCode: src?.setCode ?? meta.setCode,
        collectorNumber: src?.collectorNumber ?? meta.collectorNumber,
        mark: src?.mark ?? null,
        ...(meta.artPrintId !== undefined ? { artPrintId: meta.artPrintId } : {}),
        ...(meta.showcaseOrder !== undefined ? { showcaseOrder: meta.showcaseOrder } : {}),
        ...(meta.accentHex ? { accentHex: meta.accentHex } : {}),
      });
    }
  let rows: Indexed[] | undefined;
  function index() {
    if (rows) return rows;
    rows = Array.from(byId.values(), indexed).sort(
      (a, b) =>
        (a.row.showcaseOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.row.showcaseOrder ?? Number.MAX_SAFE_INTEGER) ||
        order[a.row.category] - order[b.row.category] ||
        a.row.printId - b.row.printId,
    );
    byId.clear();
    return rows;
  }
  function page(format: string, raw: unknown): PublicCatalogPage {
    const profile = selection(provider, format);
    const query = searchQuery.parse(raw);
    check(query.browseRevision);
    const attrs =
      query.attributes
        ?.split(",")
        .map(Number)
        .sort((a, b) => a - b) ?? [];
    if (new Set(attrs).size !== attrs.length) fail();
    const terms = fold(query.q ?? "")
      .split(/\s+/u)
      .filter(Boolean);
    const key = catalogHash([
      browseRevision,
      format,
      terms,
      query.category,
      attrs,
      query.availability,
      query.limit,
    ]);
    let skip = 0;
    if (query.cursor !== undefined) {
      const match = /^1\.([a-f0-9]{64})\.([1-9][0-9]{0,7})$/u.exec(query.cursor);
      if (!match) fail();
      if (match[1] !== key) fail(409);
      skip = Number(match[2]);
      if (skip % query.limit !== 0) fail();
    }
    const result: PublicCatalogBrowseRow[] = [];
    let total = 0;
    for (const { row, index: words } of index()) {
      const playable = Object.hasOwn(profile.content.prints, row.printId);
      if (
        (query.availability === "playable" && !playable) ||
        (query.availability === "catalog_only" && playable) ||
        (query.category !== "all" && row.category !== query.category) ||
        (attrs.length && (row.attribute === null || !attrs.includes(row.attribute))) ||
        !terms.every((t) => words.includes(t))
      )
        continue;
      if (total++ >= skip && result.length < query.limit)
        result.push({
          ...row,
          availability: playable ? "playable" : "catalog_only",
          eligibility: "unknown",
        });
    }
    if (skip && skip >= total) fail();
    return {
      ...forFormat(format),
      rows: result,
      total,
      nextCursor: skip + result.length < total ? `1.${key}.${skip + result.length}` : null,
    };
  }
  function lookup(format: string, raw: unknown): PublicCatalogLookup {
    const profile = selection(provider, format);
    const query = lookupQuery.parse(raw);
    check(query.browseRevision);
    const ids = query.ids.split(",").map(Number);
    if (!ids.every(Number.isSafeInteger) || new Set(ids).size !== ids.length) fail();
    const cards: PublicCatalogLookup["cards"] = {};
    for (const id of ids)
      if (Object.hasOwn(profile.content.prints, id)) {
        const face = profile.face ? profile.face(id) : profile.catalog[id];
        if (!face) throw Error("MISSING_CATALOG_FACE");
        cards[id] = face;
      }
    return { ...forFormat(format), cards };
  }
  return { manifest, page, lookup };
}
export type BrowseCatalog = ReturnType<typeof createBrowseCatalog>;
