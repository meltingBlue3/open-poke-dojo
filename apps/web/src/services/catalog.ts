import type {
  PublicCatalog,
  PublicFormatCatalog,
  PublicCardFaces,
} from "@open-poke-dojo/protocol/client";
import { dealTestHand, type Format } from "@open-poke-dojo/cards/client";

// Installed before importing the app. Each format owns its own effective faces;
// a reload is the boundary for changing the active content version.
export let catalog: PublicCatalog;
let formatCatalogs: ReadonlyMap<Format, PublicCardFaces>;
const EMPTY_FACES: PublicCardFaces = Object.freeze({});

export function installCatalog(value: PublicCatalog, scoped: readonly PublicFormatCatalog[]) {
  if (
    !value.contentVersion ||
    !["verification", "package"].includes(value.catalogNamespace) ||
    !value.formats.length ||
    new Set(value.formats).size !== value.formats.length ||
    value.formats.some((format) => !value.formatMeta[format]) ||
    scoped.length !== value.formats.length
  )
    throw Error("Missing catalog");
  const next = new Map<Format, PublicCardFaces>();
  for (const entry of scoped) {
    if (
      entry.catalogNamespace !== value.catalogNamespace ||
      entry.contentVersion !== value.contentVersion ||
      !value.formats.includes(entry.format) ||
      next.has(entry.format) ||
      !Object.keys(entry.cards).length ||
      Object.entries(entry.cards).some(
        ([id, card]) => Number(id) !== card.printId || !card.formats.includes(entry.format),
      )
    )
      throw Error("Mismatched format catalog");
    next.set(entry.format, entry.cards);
  }
  catalog = value;
  formatCatalogs = next;
}
export function cardsForFormat(format: Format): PublicCardFaces {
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
