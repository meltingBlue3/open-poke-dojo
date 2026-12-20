import type { ExecutionManifest } from "./schema.js";

/** Public fields of the complete starter catalog, independent of the cards
 * held by either seat. Asset aliases and executable effects stay out. */
export function projectCatalog(execution: ExecutionManifest) {
  const definitions = new Map(execution.definitions.map((d) => [d.definitionId, d]));
  return execution.prints.map((print) => {
    const item = definitions.get(print.definitionId);
    if (
      !item ||
      item.gameplayId !== print.gameplayId ||
      item.definitionRevision !== print.definitionRevision ||
      item.rule.category !== print.category
    )
      throw Error("CONTENT_INCOMPATIBLE");
    const { rule } = item;
    const base = { printId: print.printId, name: print.name, available: true };
    switch (rule.category) {
      case "energy":
        return { ...base, category: rule.category, attribute: rule.provides[0] };
      case "pokemon":
        return {
          ...base,
          category: rule.category,
          stage: rule.stage,
          attribute: rule.attribute,
          hp: rule.hp,
          retreat: rule.retreat,
          attacks: rule.attacks.map(({ id, name, damage, cost }) => ({
            id,
            name,
            damage,
            cost: [...cost],
          })),
        };
      case "trainer":
        return { ...base, category: rule.category, subtype: rule.subtype, text: print.publicText };
    }
  });
}
