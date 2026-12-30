import { afterEach, expect, test, vi } from "vitest";
import { formatFixtures, manifest } from "./catalog-fixture";
import type { PublicCatalogLookup } from "@open-poke-dojo/protocol/client";
import {
  arePrintFacesLoaded,
  cardsForFormat,
  ensurePrintFaces,
  installCatalog,
  setPrintFaceLoader,
} from "../src/services/catalog";

const revision = "b".repeat(64),
  formats = Object.fromEntries(manifest.formats.map((f) => [f, revision]));
const current = { ...manifest, browseRevision: revision, formatRevisions: formats };
function reply(format: string, ids: readonly string[]): PublicCatalogLookup {
  const s = formatFixtures.find((e) => e.format === format)!;
  return {
    ...s,
    formatRevision: revision,
    browseRevision: revision,
    cards: Object.fromEntries(ids.filter((id) => s.cards[id]).map((id) => [id, s.cards[id]!])),
  };
}
afterEach(() => installCatalog(manifest, formatFixtures));
test("overlapping lookups batch missing IDs, remember negative results, and return requested keys only", async () => {
  installCatalog(current);
  const load = vi.fn(async (format: string, ids: string[]) => reply(format, ids));
  setPrintFaceLoader(load);
  expect(cardsForFormat("expanded")).toEqual({});
  const a = ensurePrintFaces("standard", ["cn:209", "cn:1", "cn:209", "cn:999999"]);
  const b = ensurePrintFaces("standard", ["cn:209", "cn:9001"]);
  expect(Object.keys(await a).sort()).toEqual(["cn:1", "cn:209"]);
  expect(Object.keys(await b).sort()).toEqual(["cn:209", "cn:9001"]);
  expect(load.mock.calls).toEqual([
    ["standard", ["cn:1", "cn:209", "cn:999999"]],
    ["standard", ["cn:9001"]],
  ]);
  expect(arePrintFacesLoaded("standard", ["cn:999999"])).toBe(true);
  expect(arePrintFacesLoaded("expanded", ["cn:999999"])).toBe(false);
  expect(await ensurePrintFaces("standard", ["cn:999999"])).toEqual({});
  expect(await ensurePrintFaces("standard", [])).toEqual({});
  await expect(ensurePrintFaces("undeclared", ["cn:1"])).rejects.toThrow("Unknown format");
  expect(load).toHaveBeenCalledTimes(2);
});
test("splits large collections into bounded unique batches; malformed/failed batches cannot populate the cache", async () => {
  installCatalog(current);
  const load = vi.fn(async (format: string, ids: string[]) => reply(format, ids));
  setPrintFaceLoader(load);
  await ensurePrintFaces(
    "standard",
    Array.from({ length: 130 }, (_, i) => "cn:" + (100000 + i)),
  );
  expect(load.mock.calls.map(([, ids]) => ids.length)).toEqual([64, 64, 2]);
  setPrintFaceLoader(async () => reply("standard", ["cn:1", "cn:209"]));
  await expect(ensurePrintFaces("standard", ["cn:1"])).rejects.toThrow("Unrequested print");
  expect(arePrintFacesLoaded("standard", ["cn:1"])).toBe(false);
  setPrintFaceLoader(load);
  expect((await ensurePrintFaces("standard", ["cn:1"]))["cn:1"]).toBeDefined();
});
test("old response is discarded on reinstall; same-version different browse revisions are rejected", async () => {
  installCatalog(current);
  const old = Promise.withResolvers<PublicCatalogLookup>();
  setPrintFaceLoader(() => old.promise);
  const obsolete = ensurePrintFaces("standard", ["cn:209"]);
  await Promise.resolve();
  installCatalog({ ...current, browseRevision: "d".repeat(64) });
  setPrintFaceLoader(async () => reply("standard", ["cn:209"]));
  await expect(ensurePrintFaces("standard", ["cn:209"])).rejects.toThrow("Browse catalog changed");
  expect(cardsForFormat("standard")).toEqual({});
  old.resolve(reply("standard", ["cn:209"]));
  await expect(obsolete).rejects.toThrow("Catalog scope changed");
  expect(cardsForFormat("standard")).toEqual({});
});
