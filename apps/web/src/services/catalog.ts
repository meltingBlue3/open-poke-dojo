import type {
  PublicCatalog,
  PublicFormatCatalog,
  PublicCardFaces,
} from "@open-poke-dojo/protocol/client";
import { dealTestHand, type Format } from "@open-poke-dojo/cards/client";

// Installed before importing the app. Each format owns its own effective faces;
// a reload is the boundary for changing the active content version.
export let catalog: PublicCatalog;
type Loader = (format: Format) => Promise<PublicFormatCatalog>;
let loadFormat: Loader | undefined;
let formatCatalogs = new Map<Format, PublicCardFaces>();
let pending = new Map<Format, Promise<PublicCardFaces>>();
const EMPTY_FACES: PublicCardFaces = Object.freeze({});

export class CatalogChanged extends Error {}

function validateResponse(manifest: PublicCatalog, format: Format, result: PublicFormatCatalog) {
  if (
    result.catalogNamespace !== manifest.catalogNamespace ||
    result.contentVersion !== manifest.contentVersion ||
    (result.format === format && result.formatRevision !== manifest.formatRevisions?.[format])
  )
    throw new CatalogChanged("Mismatched format catalog: release changed");
  if (
    result.format !== format ||
    !manifest.formats.includes(format) ||
    !Object.keys(result.cards).length ||
    Object.entries(result.cards).some(
      ([id, card]) => Number(id) !== card.printId || !card.formats.includes(format),
    )
  ) {
    throw Error("Mismatched format catalog");
  }
}
export function installCatalog(value: PublicCatalog, scoped: readonly PublicFormatCatalog[] = []) {
  if (
    !value.contentVersion ||
    !["verification", "package"].includes(value.catalogNamespace) ||
    !value.formats.length ||
    new Set(value.formats).size !== value.formats.length ||
    (value.formatRevisions !== undefined &&
      (Object.keys(value.formatRevisions).length !== value.formats.length ||
        value.formats.some(
          (format) => !/^[a-f0-9]{64}$/u.test(value.formatRevisions![format] ?? ""),
        ))) ||
    value.formats.some((format) => value.formatMeta[format]?.id !== format)
  )
    throw Error("Missing catalog");
  const next = new Map<Format, PublicCardFaces>();
  for (const entry of scoped) {
    if (next.has(entry.format)) throw Error("Mismatched format catalog");
    validateResponse(value, entry.format, entry);
    next.set(entry.format, entry.cards);
  }
  catalog = value;
  // One generation per installed namespace/version: a pending older response
  // must not populate the new scope even if it arrives after a successful fetch.
  formatCatalogs = next;
  pending = new Map();
}
export function setFormatCatalogLoader(loader: Loader) {
  loadFormat = loader;
}
export function isFormatCatalogLoaded(format: Format) {
  return formatCatalogs.has(format);
}
export function ensureFormatCatalog(format: Format): Promise<PublicCardFaces> {
  const manifest = catalog;
  if (!manifest?.formats.includes(format)) return Promise.reject(Error("Unknown format"));
  const cache = formatCatalogs,
    requests = pending,
    loader = loadFormat;
  const ready = cache.get(format);
  if (ready) return Promise.resolve(ready);
  const active = requests.get(format);
  if (active) return active;
  if (!loader) return Promise.reject(Error("Missing format catalog loader"));
  const request = Promise.resolve()
    .then(() => loader(format))
    .then((result) => {
      if (cache !== formatCatalogs) throw Error("Catalog scope changed");
      validateResponse(manifest, format, result);
      cache.set(format, result.cards);
      return result.cards;
    })
    .finally(() => requests.delete(format));
  requests.set(format, request);
  return request;
}
export function cardsForFormat(format: Format): PublicCardFaces {
  // Reads in display and art helpers must never cause I/O or trigger loading other formats.
  return formatCatalogs.get(format) ?? EMPTY_FACES;
}
export function catalogScope() {
  const { catalogNamespace, contentVersion } = catalog;
  return { catalogNamespace, contentVersion };
}
export function sampleHand(deck: number[], seed: number, format: Format) {
  const cards = cardsForFormat(format);
  return dealTestHand(deck, seed, (id) => {
    const c = cards[id];
    if (!c) throw Error("Unknown print in selected format");
    return {
      basic: c.category === "pokemon" && !!c.basic && !c.setup,
      optional: c.setup === "active" || c.setup === "optional",
    };
  });
}
