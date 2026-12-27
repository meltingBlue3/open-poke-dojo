import type { CardDefinition, Energy } from "@open-poke-dojo/engine";

export const pkm = (d: CardDefinition) => d.category === "pokemon";

export const colored = (v: typeof Energy.Grass | typeof Energy.Psychic) => (d: CardDefinition) =>
  (d.category === "pokemon" && d.attribute === v) ||
  (d.category === "energy" && d.basic && !!d.provides?.includes(v));
