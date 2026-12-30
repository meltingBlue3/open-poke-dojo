import { comparePrintId, isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { createHash } from "node:crypto";
import type {
  CatalogPrintSummary,
  PublicCatalogBrowseRow,
  PublicCatalogLookup,
  PublicCatalogPage,
} from "@open-poke-dojo/protocol";
import { FormatSchema } from "@open-poke-dojo/protocol";
import type { CardCatalogEntry, ResolvedProfile } from "@open-poke-dojo/cards";
import { POKEMON_STAGES, RULE_TAGS } from "@open-poke-dojo/engine";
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
  subtype: z.enum(["item", "supporter", "pokemon_tool", "stadium"]).optional(),
  stage: z.enum(POKEMON_STAGES).optional(),
  ruleTag: z.enum(RULE_TAGS).optional(),
  energyKind: z.enum(["basic", "special"]).optional(),
  dedupe: z.enum(["name"]).optional(),
  sort: z.literal("printIdDesc").optional(),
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
type SearchQuery = z.infer<typeof searchQuery>;

function matchesPlayableFacets(profile: ResolvedProfile, printId: string, query: SearchQuery) {
  if (!query.subtype && !query.stage && !query.ruleTag && !query.energyKind) return true;
  const member = profile.content.prints[printId];
  const def = member ? profile.content.definitions[member.gameplayId] : undefined;
  if (!def) return false;
  if (query.subtype && (def.category !== "trainer" || def.subtype !== query.subtype)) return false;
  if (query.stage) {
    const mon = def.category === "pokemon" ? def : def.asPokemon;
    if (!mon || (mon.stage ?? "basic") !== query.stage) return false;
  }
  if (query.ruleTag && !def.ruleTags?.includes(query.ruleTag)) return false;
  if (query.energyKind) {
    if (def.category !== "energy") return false;
    if (query.energyKind === "basic" ? !def.basic : !!def.basic) return false;
  }
  return true;
}

function collectBrowsePage(
  entries: readonly Indexed[],
  profile: ResolvedProfile,
  query: SearchQuery,
  attrs: readonly number[],
  terms: readonly string[],
  skip: number,
) {
  const result: PublicCatalogBrowseRow[] = [];
  const seenNames = query.dedupe === "name" ? new Set<string>() : null;
  let total = 0;
  for (const { row, index: words } of entries) {
    const playable = Object.hasOwn(profile.content.prints, row.printId);
    if (
      (query.availability === "playable" && !playable) ||
      (query.availability === "catalog_only" && playable) ||
      (query.category !== "all" && row.category !== query.category) ||
      (attrs.length && (row.attribute === null || !attrs.includes(row.attribute))) ||
      !terms.every((t) => words.includes(t)) ||
      !matchesPlayableFacets(profile, row.printId, query)
    )
      continue;
    if (seenNames) {
      const foldedName = fold(row.name);
      if (seenNames.has(foldedName)) continue;
      seenNames.add(foldedName);
    }
    if (total++ >= skip && result.length < query.limit)
      result.push({
        ...row,
        availability: playable ? "playable" : "catalog_only",
        eligibility: "unknown",
      });
  }
  return { result, total };
}
const lookupQuery = z.strictObject({
  ids: z
    .string()
    .min(1)
    .max(8192)
    .refine((text) => {
      const ids = text.split(",");
      return ids.length <= 64 && ids.every(isCardPrintId);
    }),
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
  const byId = new Map<string, Indexed["row"]>();
  for (const row of input?.prints ?? []) byId.set(row.printId, row);
  // A physical print has one identity across release and discovery. Looking up a
  // compact summary never expands format faces, or confers gameplay on missing IDs.
  const admitted = new Set<string>();
  for (const profile of Object.values(provider.profiles))
    for (const value of Object.keys(profile.content.prints)) {
      const id = value;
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
  let descending: Indexed[] | undefined;
  function orderedRows(sort: SearchQuery["sort"]) {
    if (!sort) return index();
    descending ??= [...index()].sort((a, b) => comparePrintId(b.row.printId, a.row.printId));
    return descending;
  }
  function index() {
    if (rows) return rows;
    rows = Array.from(byId.values(), indexed).sort(
      (a, b) =>
        (a.row.showcaseOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.row.showcaseOrder ?? Number.MAX_SAFE_INTEGER) ||
        order[a.row.category] - order[b.row.category] ||
        comparePrintId(a.row.printId, b.row.printId),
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
      query.subtype ?? null,
      query.stage ?? null,
      query.ruleTag ?? null,
      query.energyKind ?? null,
      query.dedupe ?? null,
      query.sort ?? null,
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
    const entries = orderedRows(query.sort);
    const { result, total } = collectBrowsePage(entries, profile, query, attrs, terms, skip);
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
    const ids = query.ids.split(",");
    if (new Set(ids).size !== ids.length) fail();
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
