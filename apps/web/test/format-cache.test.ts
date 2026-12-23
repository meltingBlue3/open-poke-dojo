import { afterEach, expect, test, vi } from "vitest";
import { formatFixtures, manifest } from "./catalog-fixture";
import type { PublicFormatCatalog } from "@open-poke-dojo/protocol/client";
import {
  cardsForFormat,
  ensureFormatCatalog,
  installCatalog,
  isFormatCatalogLoaded,
  setFormatCatalogLoader,
} from "../src/services/catalog";

afterEach(() => installCatalog(manifest, formatFixtures));

test("requests only the selected formats once, even through concurrent consumers and a switch back", async () => {
  const request = vi.fn(async (format: string) => formatFixtures.find((c) => c.format === format)!);
  setFormatCatalogLoader(request);
  installCatalog(manifest);
  // Listing formats and asking what art/faces are already present are side-effect free.
  expect(cardsForFormat("expanded")).toEqual({});
  expect(request).not.toHaveBeenCalled();
  const a = ensureFormatCatalog("standard");
  expect(ensureFormatCatalog("standard")).toBe(a);
  await a;
  expect(request.mock.calls).toEqual([["standard"]]);
  expect(isFormatCatalogLoaded("expanded")).toBe(false);
  await ensureFormatCatalog("expanded");
  await ensureFormatCatalog("standard");
  expect(request.mock.calls).toEqual([["standard"], ["expanded"]]);
  await expect(ensureFormatCatalog("era-undeclared")).rejects.toThrow("Unknown format");
  expect(request).toHaveBeenCalledTimes(2);
});

test("late loads cannot cross content version or namespace; wrong-format replies are retryable", async () => {
  const old = Promise.withResolvers<PublicFormatCatalog>();
  const current = {
    ...manifest,
    catalogNamespace: "package" as const,
    contentVersion: "release-b",
  };
  const release = {
    ...formatFixtures[0]!,
    catalogNamespace: current.catalogNamespace,
    contentVersion: current.contentVersion,
  };
  const request = vi
    .fn<(format: string) => Promise<PublicFormatCatalog>>()
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ ...release, format: "expanded" })
    .mockResolvedValueOnce(release);
  setFormatCatalogLoader(request);
  installCatalog(manifest);
  const obsolete = ensureFormatCatalog("standard");
  await Promise.resolve();
  installCatalog(current);
  await expect(ensureFormatCatalog("standard")).rejects.toThrow("Mismatched format catalog");
  expect(isFormatCatalogLoaded("standard")).toBe(false);
  await expect(ensureFormatCatalog("standard")).resolves.toBe(release.cards);
  old.resolve(formatFixtures[0]!);
  await expect(obsolete).rejects.toThrow("Catalog scope changed");
  expect(cardsForFormat("standard")).toBe(release.cards);
});
