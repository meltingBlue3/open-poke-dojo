import { afterEach, expect, test, vi } from "vitest";
import type { PublicCatalog, PublicCatalogPage } from "@open-poke-dojo/protocol/client";
import {
  browseParams,
  fetchBrowsePage,
  validateBrowsePage,
  type BrowseFilter,
} from "../src/services/catalogBrowse";
import { CatalogChanged } from "../src/services/catalog";

const manifest: PublicCatalog = {
  catalogNamespace: "package",
  contentVersion: "v1",
  formats: ["standard"],
  formatMeta: { standard: { id: "standard", name: "标准" } },
  formatRevisions: { standard: "b".repeat(64) },
  browseRevision: "c".repeat(64),
};
const base: BrowseFilter = {
  format: "standard",
  q: "",
  category: "all",
  availability: "all",
  attributes: [],
};
const page: PublicCatalogPage = {
  catalogNamespace: "package",
  contentVersion: "v1",
  format: "standard",
  formatRevision: "b".repeat(64),
  browseRevision: "c".repeat(64),
  total: 6800,
  nextCursor: null,
  rows: [
    {
      printId: "cn:32",
      name: "资料卡",
      category: "pokemon",
      setCode: "AB",
      collectorNumber: "002",
      attribute: 1,
      mark: null,
      availability: "catalog_only",
      eligibility: "unknown",
    },
  ],
};
afterEach(() => vi.unstubAllGlobals());

test("a bounded print request pins its revision, cursor, canonical facets and cancellation signal", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(page));
  vi.stubGlobal("fetch", fetcher);
  const controller = new AbortController();
  const filter = { ...base, q: "  AB 002 ", category: "pokemon" as const, attributes: [2, 1, 1] };
  expect(await fetchBrowsePage(manifest, filter, 48, "opaque", controller.signal)).toEqual(page);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [path, options] = fetcher.mock.calls[0]!;
  const url = new URL(path, "https://localhost");
  expect(url.pathname).toBe("/api/catalog/formats/standard/prints");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: "AB 002",
    category: "pokemon",
    attributes: "1,2",
    availability: "all",
    limit: "48",
    cursor: "opaque",
    browseRevision: manifest.browseRevision,
  });
  expect(options).toEqual({ credentials: "omit", signal: controller.signal });
  expect(browseParams({ ...filter, attributes: [1, 2] }, 48).toString()).toEqual(
    browseParams(filter, 48).toString(),
  );
});
test("release and browse revision mismatches cannot re-enter the query cache", () => {
  for (const delta of [
    { catalogNamespace: "verification" as const },
    { contentVersion: "v2" },
    { formatRevision: "wrong" },
    { browseRevision: "changed" },
  ]) {
    expect(() => validateBrowsePage(manifest, base, 48, { ...page, ...delta })).toThrow(
      CatalogChanged,
    );
  }
});
test("invalid, duplicated, foreign-format or catalog-only builder results are rejected", () => {
  expect(validateBrowsePage(manifest, base, 1, page)).toBe(page);
  const row = page.rows[0]!;
  for (const bad of [
    { ...page, format: "expanded" },
    { ...page, total: 0 },
    { ...page, rows: [row, row] },
    { ...page, rows: [{ ...row, attribute: 99 }] },
    { ...page, nextCursor: "" },
    { ...page, rows: [row, row], nextCursor: "more" },
  ]) {
    expect(() => validateBrowsePage(manifest, base, 1, bad)).toThrow();
  }
  expect(() =>
    validateBrowsePage(manifest, { ...base, availability: "playable" }, 48, page),
  ).toThrow();
  expect(() => validateBrowsePage(manifest, { ...base, category: "trainer" }, 48, page)).toThrow();
  expect(() => validateBrowsePage(manifest, { ...base, attributes: [2] }, 48, page)).toThrow();
});
test("missing or stale format can reload; a transient failure remains retryable", async () => {
  for (const status of [404, 409, 503]) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
    const pending = fetchBrowsePage(manifest, base, 48, null);
    if (status === 503) await expect(pending).rejects.toThrow("503");
    else await expect(pending).rejects.toBeInstanceOf(CatalogChanged);
  }
});
