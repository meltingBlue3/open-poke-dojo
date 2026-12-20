// Safe for the player client. Keep verification assets, authoring schemas
// and the release reader out of the module graph, including in Vite dev.
export { validDraft, expandDeck, type DeckCardEntry } from "./decks.js";
export { dealTestHand, drawNextTestCard } from "./test-hand.js";
export { canonicalBytes, readContentJson } from "./package/codec.js";
