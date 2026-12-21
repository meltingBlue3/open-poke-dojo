import type { PublicCatalog } from "@open-poke-dojo/protocol/client";
import { dealTestHand } from "@open-poke-dojo/cards/client";

// Installed before the app (including persisted state) is imported. A reload
// is the boundary for a new catalog. Historical faces belong only to a match.
export let catalog: PublicCatalog;
export let CARD_CATALOG: PublicCatalog["cards"];
export let PRESET_DECKS: PublicCatalog["presets"];
export function installCatalog(value: PublicCatalog) {
  if (
    !value.contentVersion ||
    !["verification", "package"].includes(value.catalogNamespace) ||
    !value.formats.length ||
    !Object.keys(value.cards).length ||
    !Array.isArray(value.presets)
  )
    throw Error("Missing catalog");
  catalog = value;
  CARD_CATALOG = value.cards;
  PRESET_DECKS = value.presets;
}
export function catalogScope() {
  const { catalogNamespace, contentVersion } = catalog;
  return { catalogNamespace, contentVersion };
}
export function sampleHand(deck: number[], seed: number) {
  return dealTestHand(deck, seed, (id) => {
    const c = CARD_CATALOG[id];
    if (!c) throw Error("Unknown print");
    return {
      basic: c.category === "pokemon" && !!c.basic && !c.setup,
      optional: c.setup === "active" || c.setup === "optional",
    };
  });
}
