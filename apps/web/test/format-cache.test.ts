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
function reply(format: string, ids: readonly number[]): PublicCatalogLookup {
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
  const load = vi.fn(async (format: string, ids: number[]) => reply(format, ids));
  setPrintFaceLoader(load);
  expect(cardsForFormat("expanded")).toEqual({});
  const a = ensurePrintFaces("standard", [209, 1, 209, 999999]);
  const b = ensurePrintFaces("standard", [209, 9001]);
  expect(Object.keys(await a).sort()).toEqual(["1", "209"]);
  expect(Object.keys(await b).sort()).toEqual(["209", "9001"]);
  expect(load.mock.calls).toEqual([
    ["standard", [1, 209, 999999]],
    ["standard", [9001]],
  ]);
  expect(arePrintFacesLoaded("standard", [999999])).toBe(true);
  expect(arePrintFacesLoaded("expanded", [999999])).toBe(false);
  expect(await ensurePrintFaces("standard", [999999])).toEqual({});
  expect(await ensurePrintFaces("standard", [])).toEqual({});
  await expect(ensurePrintFaces("undeclared", [1])).rejects.toThrow("Unknown format");
  expect(load).toHaveBeenCalledTimes(2);
});
test("splits large collections into bounded unique batches; malformed/failed batches cannot populate the cache", async () => {
  installCatalog(current);
  const load = vi.fn(async (format: string, ids: number[]) => reply(format, ids));
  setPrintFaceLoader(load);
  await ensurePrintFaces(
    "standard",
    Array.from({ length: 130 }, (_, i) => 100000 + i),
  );
  expect(load.mock.calls.map(([, ids]) => ids.length)).toEqual([64, 64, 2]);
  setPrintFaceLoader(async () => reply("standard", [1, 209]));
  await expect(ensurePrintFaces("standard", [1])).rejects.toThrow("Unrequested print");
  expect(arePrintFacesLoaded("standard", [1])).toBe(false);
  setPrintFaceLoader(load);
  expect((await ensurePrintFaces("standard", [1]))[1]).toBeDefined();
});
test("old response is discarded on reinstall; same-version different browse revisions are rejected", async () => {
  installCatalog(current);
  const old = Promise.withResolvers<PublicCatalogLookup>();
  setPrintFaceLoader(() => old.promise);
  const obsolete = ensurePrintFaces("standard", [209]);
  await Promise.resolve();
  installCatalog({ ...current, browseRevision: "d".repeat(64) });
  setPrintFaceLoader(async () => reply("standard", [209]));
  await expect(ensurePrintFaces("standard", [209])).rejects.toThrow("Browse catalog changed");
  expect(cardsForFormat("standard")).toEqual({});
  old.resolve(reply("standard", [209]));
  await expect(obsolete).rejects.toThrow("Catalog scope changed");
  expect(cardsForFormat("standard")).toEqual({});
});
