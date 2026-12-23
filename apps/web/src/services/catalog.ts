import type {
  PublicCatalog,
  PublicFormatCatalog,
  PublicCatalogLookup,
  PublicCardFaces,
} from "@open-poke-dojo/protocol/client";
import { dealTestHand, type Format } from "@open-poke-dojo/cards/client";

// Only requested effective faces are hydrated. Match/replay faces never enter this cache.
export let catalog: PublicCatalog;
type Loader = (format: Format, ids: number[]) => Promise<PublicCatalogLookup>;
let loadFaces: Loader | undefined;
interface Entries {
  faces: PublicCardFaces;
  absent: Set<number>;
  pending: Map<number, Promise<void>>;
}
let formats = new Map<Format, Entries>();
const EMPTY_FACES: PublicCardFaces = Object.freeze({});
export class CatalogChanged extends Error {}

function scopeMatches(value: PublicCatalog, format: Format, result: PublicFormatCatalog) {
  if (
    result.catalogNamespace !== value.catalogNamespace ||
    result.contentVersion !== value.contentVersion ||
    (result.format === format && result.formatRevision !== value.formatRevisions?.[format])
  )
    throw new CatalogChanged("Mismatched format catalog: release changed");
  if (
    result.format !== format ||
    !value.formats.includes(format) ||
    Object.entries(result.cards).some(
      ([id, face]) =>
        String(face.printId) !== id ||
        !Number.isSafeInteger(face.printId) ||
        face.printId < 1 ||
        !face.formats.includes(format),
    )
  )
    throw Error("Mismatched format catalog");
}
function empty(): Entries {
  return { faces: Object.create(null) as PublicCardFaces, absent: new Set(), pending: new Map() };
}
export function installCatalog(value: PublicCatalog, scoped: readonly PublicFormatCatalog[] = []) {
  if (
    !value.contentVersion ||
    !["verification", "package"].includes(value.catalogNamespace) ||
    !value.formats.length ||
    new Set(value.formats).size !== value.formats.length ||
    (value.formatRevisions !== undefined &&
      (Object.keys(value.formatRevisions).length !== value.formats.length ||
        value.formats.some((f) => !/^[a-f0-9]{64}$/u.test(value.formatRevisions![f] ?? "")))) ||
    (value.browseRevision !== undefined && !/^[a-f0-9]{64}$/u.test(value.browseRevision)) ||
    value.formats.some((f) => value.formatMeta[f]?.id !== f)
  )
    throw Error("Missing catalog");
  const next = new Map<Format, Entries>();
  for (const entry of scoped) {
    if (next.has(entry.format)) throw Error("Mismatched format catalog");
    scopeMatches(value, entry.format, entry);
    next.set(entry.format, { ...empty(), faces: { ...entry.cards } });
  }
  catalog = value;
  formats = next;
}
export function setPrintFaceLoader(loader: Loader) {
  loadFaces = loader;
}

export function cardsForFormat(format: Format): PublicCardFaces {
  return formats.get(format)?.faces ?? EMPTY_FACES;
}
export function arePrintFacesLoaded(format: Format, ids: readonly number[]): boolean {
  const scope = formats.get(format);
  return (
    Boolean(catalog?.formats.includes(format)) &&
    ids.every((id) => scope?.faces[id] !== undefined || scope?.absent.has(id))
  );
}
export function selectedPrintFaces(format: Format, ids: readonly number[]): PublicCardFaces {
  const faces = cardsForFormat(format);
  return Object.fromEntries(
    ids.filter((id) => faces[id] !== undefined).map((id) => [id, faces[id]!]),
  );
}
/** De-duplicate even partially overlapping lookups; a response may populate only IDs it was asked for. */
export async function ensurePrintFaces(
  format: Format,
  ids: readonly number[],
): Promise<PublicCardFaces> {
  const manifest = catalog,
    active = formats,
    loader = loadFaces;
  if (!manifest?.formats.includes(format)) throw Error("Unknown format");
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) throw Error("Invalid print ID");
  let record = formats.get(format);
  if (!record) {
    record = empty();
    formats.set(format, record);
  }
  const scope = record;
  const distinct = [...new Set(ids)].sort((a, b) => a - b);
  const waits = new Set<Promise<void>>(),
    missing: number[] = [];
  for (const id of distinct) {
    const flight = scope.pending.get(id);
    if (flight) waits.add(flight);
    else if (!scope.faces[id] && !scope.absent.has(id)) missing.push(id);
  }
  if (missing.length && !loader) throw Error("Missing print lookup");
  // The HTTP contract bounds each batch (deck collections can have >64 distinct prints).
  for (let i = 0; i < missing.length; i += 64) {
    const batch = missing.slice(i, i + 64),
      requested = new Set(batch);
    const request = Promise.resolve()
      .then(() => loader!(format, batch))
      .then((result) => {
        if (active !== formats) throw new CatalogChanged("Catalog scope changed");
        scopeMatches(manifest, format, result);
        if (manifest.browseRevision !== result.browseRevision)
          throw new CatalogChanged("Browse catalog changed");
        if (Object.keys(result.cards).some((k) => !requested.has(Number(k))))
          throw Error("Unrequested print in lookup");
        for (const id of batch) {
          if (result.cards[id]) scope.faces[id] = result.cards[id]!;
          else {
            // A bad import must not leave an unbounded history of guessed IDs.
            if (scope.absent.size >= 1024) scope.absent.delete(scope.absent.values().next().value!);
            scope.absent.add(id);
          }
        }
      })
      .finally(() => {
        for (const id of batch) scope.pending.delete(id);
      });
    for (const id of batch) scope.pending.set(id, request);
    waits.add(request);
  }
  await Promise.all(waits);
  if (active !== formats) throw new CatalogChanged("Catalog scope changed");
  return selectedPrintFaces(format, distinct);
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
