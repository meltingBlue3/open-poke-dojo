import type { CardDefinition } from "@open-poke-dojo/engine";

// Off-board print presentation: flexible Energy has no single typed icon.
export function cardAttribute(d: CardDefinition) {
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  if (mon) return mon.attribute;
  if (d.category !== "energy") return undefined;
  if (d.provides?.[0]) return d.provides[0];
  const units = d.energyProfile?.units,
    first = units?.[0]?.[0];
  return first && units?.every((unit) => unit.length === 1 && unit[0] === first) ? first : 11;
}
