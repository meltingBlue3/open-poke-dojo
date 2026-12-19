import { CARD_CATALOG, standardPlayableContent } from "@open-poke-dojo/cards/verification";
import type { CardInPlayHud, SpecialStatusKind } from "@open-poke-dojo/ui";

export interface ProjectedEntityShape {
  print: number;
  hp: number;
  statuses: SpecialStatusKind[];
  roles: string[];
  forms: number[][];
  attachments: number[];
}

/**
 * Computes accurate in-play HUD metrics strictly from observer-projected entity data
 * and immutable public card definitions (including Tool max HP bonuses such as 大护符 +50).
 */
export function buildHudFromProjectedEntity(
  entity: ProjectedEntityShape,
  compactHpOnly = false,
): CardInPlayHud {
  const card = CARD_CATALOG[entity.print];
  const baseHp = card?.hp ?? entity.hp;

  let hpBonus = 0;
  const energyCodes: number[] = [];
  let toolCount = 0;

  entity.attachments.forEach((printId, idx) => {
    const role = entity.roles[idx];
    if (role === "pokemon_tool") {
      toolCount += 1;
      const print = standardPlayableContent.prints[printId];
      const def = print ? standardPlayableContent.definitions[print.gameplayId] : undefined;
      if (def?.hpBonus && def.hpBonus > 0) {
        hpBonus += def.hpBonus;
      }
    } else if (role === "basic_energy" || role === "special_energy") {
      const code = CARD_CATALOG[printId]?.attribute ?? 11;
      energyCodes.push(code);
    }
  });

  const effectiveMaxHp = Math.max(baseHp + hpBonus, entity.hp);

  return {
    remainingHp: entity.hp,
    maxHp: effectiveMaxHp,
    ...(hpBonus > 0 ? { hpBonus } : {}),
    energyCodes,
    toolCount,
    statuses: entity.statuses,
    evolutionDepth: entity.forms.length,
    compactHpOnly,
  };
}
