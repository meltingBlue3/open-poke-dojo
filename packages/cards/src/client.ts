// Safe for the player client. Keep verification assets, authoring schemas
// and the release reader out of the module graph, including in Vite dev.
export { validDraft, expandDeck, type PresetDeck, type DeckCardEntry } from "./decks.js";
export type * from "./catalog-types.js";
export { testHandStats, dealTestHand, drawNextTestCard } from "./opening-hand.js";
export { canonicalBytes, readContentJson } from "./package/codec.js";
export {
  createDeckListParser,
  parseDeckList,
  isDeckList,
  DeckListError,
  type ImportFace,
} from "./deck-list.js";
export * from "./print-id.js";
