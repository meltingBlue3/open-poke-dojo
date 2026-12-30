import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  PublicCatalog,
  PublicCatalogBrowseRow,
  PublicCatalogPage,
} from "@open-poke-dojo/protocol/client";
import { getApiBaseUrl } from "./apiClient";
import { catalog, CatalogChanged } from "./catalog";

export type TrainerSubtypeFilter = "item" | "supporter" | "pokemon_tool" | "stadium";
export type PokemonStageFilter = "basic" | "stage1" | "stage2" | "vstar" | "vmax" | "vunion";
export type EnergyKindFilter = "basic" | "special";

export interface BrowseFilter {
  format: string;
  q: string;
  category: "all" | PublicCatalogBrowseRow["category"];
  attributes: readonly number[];
  availability: "all" | PublicCatalogBrowseRow["availability"];
  subtype?: TrainerSubtypeFilter | undefined;
  stage?: PokemonStageFilter | undefined;
  ruleTag?: string | undefined;
  energyKind?: EnergyKindFilter | undefined;
  dedupe?: "name" | undefined;
  sort?: "printIdDesc";
}
export const PAGE_SIZE = 48;
const PREVIEW_SIZE = 1;

export function browseParams(filter: BrowseFilter, limit: number) {
  const params = new URLSearchParams({
    availability: filter.availability,
    limit: String(limit),
  });
  if (filter.category !== "all") params.set("category", filter.category);
  if (filter.q.trim()) params.set("q", filter.q.trim());
  const attributes = [...new Set(filter.attributes)].sort((a, b) => a - b);
  if (attributes.length) params.set("attributes", attributes.join(","));
  if (filter.subtype) params.set("subtype", filter.subtype);
  if (filter.stage) params.set("stage", filter.stage);
  if (filter.ruleTag) params.set("ruleTag", filter.ruleTag);
  if (filter.energyKind) params.set("energyKind", filter.energyKind);
  if (filter.dedupe) params.set("dedupe", filter.dedupe);
  if (filter.sort) params.set("sort", filter.sort);
  return params;
}

/** A browser cache or an in-flight previous release cannot populate this page. */
export function validateBrowsePage(
  manifest: PublicCatalog,
  filter: BrowseFilter,
  limit: number,
  page: PublicCatalogPage,
) {
  if (
    page.catalogNamespace !== manifest.catalogNamespace ||
    page.contentVersion !== manifest.contentVersion ||
    page.formatRevision !== manifest.formatRevisions?.[filter.format] ||
    page.browseRevision !== manifest.browseRevision
  )
    throw new CatalogChanged();
  const valid =
    page.format === filter.format &&
    Number.isSafeInteger(page.total) &&
    page.total >= 0 &&
    Array.isArray(page.rows) &&
    page.rows.length <= limit &&
    page.rows.length <= page.total &&
    (page.nextCursor === null ||
      (typeof page.nextCursor === "string" &&
        page.nextCursor.length > 0 &&
        page.rows.length === limit)) &&
    page.rows.every(
      (row) =>
        row &&
        isCardPrintId(row.printId) &&
        typeof row.name === "string" &&
        row.name.length > 0 &&
        ["unknown", "legal", "illegal"].includes(row.eligibility) &&
        (row.attribute === null ||
          (Number.isInteger(row.attribute) && row.attribute >= 1 && row.attribute <= 11)) &&
        [row.setCode, row.collectorNumber, row.mark].every(
          (value) => value === null || typeof value === "string",
        ) &&
        ["pokemon", "trainer", "energy", "unknown"].includes(row.category) &&
        ["playable", "catalog_only"].includes(row.availability) &&
        (filter.availability === "all" || row.availability === filter.availability) &&
        (filter.category === "all" || row.category === filter.category) &&
        (!filter.attributes.length ||
          (row.attribute !== null && filter.attributes.includes(row.attribute))),
    ) &&
    new Set(page.rows.map((row) => row.printId)).size === page.rows.length;
  if (!valid) throw Error("Invalid catalog search response");
  return page;
}
export async function fetchBrowsePage(
  manifest: PublicCatalog,
  filter: BrowseFilter,
  limit: number,
  cursor: string | null,
  signal?: AbortSignal,
) {
  const params = browseParams(filter, limit);
  if (manifest.browseRevision) params.set("browseRevision", manifest.browseRevision);
  if (cursor !== null) params.set("cursor", cursor);
  const res = await fetch(
    getApiBaseUrl() +
      "/api/catalog/formats/" +
      encodeURIComponent(filter.format) +
      "/prints?" +
      params.toString(),
    { ...(signal ? { signal } : {}), credentials: "omit" },
  );
  if ([404, 409].includes(res.status)) throw new CatalogChanged();
  if (!res.ok) throw Error("Catalog search failed (" + res.status + ")");
  const body = (await res.json()) as PublicCatalogPage;
  return validateBrowsePage(manifest, filter, limit, body);
}

export function useBrowseSearch(search: string) {
  const q = search.trim();
  const [settled, setSettled] = useState(q);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(q), 180);
    return () => window.clearTimeout(id);
  }, [q]);
  return { q, settled: q === settled };
}

/** Cursor history belongs to one exact filter+version; never accumulate whole pages in the DOM. */
export function useCatalogBrowse(filter: BrowseFilter, enabled: boolean, preview = false) {
  const manifest = catalog;
  const size = preview ? PREVIEW_SIZE : PAGE_SIZE;
  const scope = [
    manifest.catalogNamespace,
    manifest.contentVersion,
    manifest.browseRevision,
    filter.format,
    manifest.formatRevisions?.[filter.format],
    browseParams(filter, size).toString(),
  ];
  const key = JSON.stringify(scope);
  const [position, setPosition] = useState<{ key: string; stack: (string | null)[] }>({
    key,
    stack: [null],
  });
  const stack = position.key === key ? position.stack : [null];
  // Forget the old history now, including when a user later restores that filter.
  if (position.key !== key) setPosition({ key, stack });
  const cursor = stack.at(-1) ?? null;
  const query = useQuery({
    queryKey: ["catalog-search", ...scope, cursor],
    queryFn: ({ signal }) => fetchBrowsePage(manifest, filter, size, cursor, signal),
    enabled: enabled && manifest.formats.includes(filter.format),
    staleTime: Infinity,
    gcTime: 120_000,
    retry: false,
  });
  const page = enabled && !query.isError ? query.data : undefined;
  return {
    page,
    index: stack.length,
    error: enabled ? query.error : null,
    retry: () => void query.refetch(),
    previous: () => {
      if (stack.length > 1) setPosition({ key, stack: stack.slice(0, -1) });
    },
    next: () => {
      if (page?.nextCursor) setPosition({ key, stack: [...stack, page.nextCursor] });
    },
  };
}
