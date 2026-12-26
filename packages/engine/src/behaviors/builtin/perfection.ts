import { ownerOf } from "../../modifiers/active.js";
import { definition, top } from "../../state/board.js";
import type { CardBehavior, ExtraAttack } from "../types.js";
export const perfection = Object.freeze<CardBehavior>({
  id: "perfection",
  extraAttacks(s, e) {
    const p = s.players[ownerOf(s, e)];
    const sources = [...p.bench.map(top), ...p.discard];
    const unique = new Map<string, ExtraAttack>();
    for (const source of sources) {
      const def = definition(s, source);
      if (def.category !== "pokemon" || !def.ruleTags?.some((t) => t === "GX" || t === "EX"))
        continue;
      for (const body of def.attacks) {
        if (
          body.copyOpponentAttack ||
          body.copyOwnBenchAttack ||
          body.externalCheck ||
          body.powerKind === "vstar"
        )
          continue;
        const id = "perfection:" + s.instances[source]!.printId + ":" + body.id;
        if (!unique.has(id))
          unique.set(id, { ...body, id, grant: null, borrowed: { source, slot: body.id } });
      }
    }
    return [...unique.values()];
  },
  resolveBorrowedAttack(s, id, copied) {
    if (!id.startsWith("perfection:")) return;
    const source = definition(s, copied.source);
    const form = source.asPokemon ?? (source.category === "pokemon" ? source : undefined);
    const body = form?.attacks.find(
      (a) => a.id === copied.slot && !a.copyOpponentAttack && !a.copyOwnBenchAttack,
    );
    if (body) return { declared: { ...body, id }, body };
  },
});
