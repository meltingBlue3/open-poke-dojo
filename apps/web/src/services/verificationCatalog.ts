import { CARD_CATALOG, standardPlayableContent } from "@open-poke-dojo/cards/verification";
import type { BattleCatalog } from "../utils/battleHud";

// UI hints specific to the historical sample definitions, never to a
// different catalog that happens to use the same numeric print IDs.
export const verificationCatalog: BattleCatalog = Object.fromEntries(
  Object.values(CARD_CATALOG).map((card) => {
    const bonus = standardPlayableContent.definitions[card.gameplayId]?.hpBonus;
    const switchSide =
      card.printId === 31031 ? "opponent" : card.printId === 9002 ? "self" : undefined;
    return [
      card.printId,
      { ...card, ...(bonus ? { hpBonus: bonus } : {}), ...(switchSide ? { switchSide } : {}) },
    ];
  }),
);
