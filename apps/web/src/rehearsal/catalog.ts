import { dealTestHand, expandDeck, type DeckCardEntry } from "@open-poke-dojo/cards/client";
import type { CatalogRef, PublicCatalog } from "@open-poke-dojo/protocol/client";
import { getAttributeMeta, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../utils/battleHud";

export function sameCatalog(a: CatalogRef, b: CatalogRef) {
  return (
    a.catalogNamespace === b.catalogNamespace &&
    a.catalogRevision === b.catalogRevision &&
    a.displayRevision === b.displayRevision &&
    a.format === b.format &&
    a.mode === b.mode &&
    a.protocolVersion === b.protocolVersion
  );
}
export function displayCards({ ref, cards }: PublicCatalog): BattleCatalog {
  const entries: Record<number, CardPresentation> = {};
  for (const card of cards) {
    entries[card.printId] = {
      printId: card.printId,
      name: card.name,
      category: card.category,
      formats: [ref.format],
      setCode: "演练",
      collectorNumber: String(card.printId),
      ruleTags: [],
      abilitiesSummary: [],
      accentHex: card.category === "trainer" ? "#2d8ad3" : getAttributeMeta(card.attribute).hex,
      ...(card.category === "trainer"
        ? { subtype: card.subtype, trainerText: card.text }
        : { attribute: card.attribute }),
      ...(card.category === "pokemon"
        ? { stage: card.stage, hp: card.hp, retreat: card.retreat }
        : {}),
      attacksSummary:
        card.category === "pokemon" ? card.attacks.map((a) => ({ ...a, text: "" })) : [],
    };
  }
  return entries;
}
export function drawHand(catalog: PublicCatalog, entries: DeckCardEntry[]) {
  const prints = new Map(catalog.cards.map((card) => [card.printId, card]));
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
  return dealTestHand(expandDeck(entries), seed, (id) => {
    const card = prints.get(id);
    if (!card?.available) throw Error("Unknown print");
    return { basic: card.category === "pokemon" && card.stage === "basic", optional: false };
  });
}

type DeckChoice = { id: string; deckRevision: number };
export const choiceKey = (d: DeckChoice) => d.id + "/" + d.deckRevision;

// Undefined is the initial state. An explicitly invalidated selection
// stays empty until the trainer chooses an eligible revision again.
export function keepSelection(key: string | undefined, ready: DeckChoice[]) {
  if (key === undefined) return ready.length === 1 ? choiceKey(ready[0]!) : undefined;
  return ready.some((d) => choiceKey(d) === key) ? key : "";
}
