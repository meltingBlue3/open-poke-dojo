import { borrowedAttackRef, ownerOf } from "@open-poke-dojo/engine";
import { definition, scriptId, top } from "@open-poke-dojo/engine";
import type { CardScript, ExtraAttack } from "@open-poke-dojo/engine";
export const perfection = Object.freeze<CardScript>({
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
          body.copy ||
          (body.script && s.behaviors?.get(scriptId(body.script))?.declarationCheck) ||
          body.powerKind === "vstar"
        )
          continue;
        const id = borrowedAttackRef("perfection", s.instances[source]!.printId, body.id);
        if (!unique.has(id))
          unique.set(id, { ...body, id, grant: null, borrowed: { source, slot: body.id } });
      }
    }
    return [...unique.values()];
  },
  resolveBorrowedAttack(s, id, copied) {
    if (id !== borrowedAttackRef("perfection", s.instances[copied.source]!.printId, copied.slot))
      return;
    const source = definition(s, copied.source);
    const form = source.asPokemon ?? (source.category === "pokemon" ? source : undefined);
    const body = form?.attacks.find((a) => a.id === copied.slot && !a.copy);
    if (body) return { declared: { ...body, id }, body };
  },
});
