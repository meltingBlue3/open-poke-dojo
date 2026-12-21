import { PRESET_DECKS, verificationFaces } from "@open-poke-dojo/cards/verification";
import { installCatalog } from "../src/services/catalog";
installCatalog({
  catalogNamespace: "verification",
  contentVersion: "verification",
  formats: ["standard", "expanded"],
  cards: verificationFaces(),
  presets: PRESET_DECKS,
});
