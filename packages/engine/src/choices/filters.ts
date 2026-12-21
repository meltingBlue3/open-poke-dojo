import { hasRuleBox, type CardDefinition } from "../domain/content.js";
import type { CardFilter } from "../resolution/frame.js";

// Search reads the printed category in the source zone, never a possible in-play role.
export function matchesAny(d: CardDefinition, filters: CardFilter[]) {
  return filters.some((filter) => matchesFilter(d, filter));
}

export function matchesFilter(d: CardDefinition, filter: CardFilter): boolean {
  switch (filter) {
    case "basic_energy":
      return d.category === "energy" && d.basic;
    case "no_rule_pokemon":
      return d.category === "pokemon" && !hasRuleBox(d);
    case "evolution":
      return d.category === "pokemon" && !d.basic && d.stage !== "vunion";
    case "trainer":
    case "pokemon":
    case "energy":
      return d.category === filter;
    default:
      return d.category === "trainer" && d.subtype === filter;
  }
}
