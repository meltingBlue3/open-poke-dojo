import type { CardInPlayHud, CardPresentation, SpecialStatusKind } from "@open-poke-dojo/ui";

export type BattleCatalog = Readonly<
  Record<
    number,
    CardPresentation & {
      hpBonus?: number;
      switchSide?: "self" | "opponent";
    }
  >
>;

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
  catalog: BattleCatalog,
  entity: ProjectedEntityShape,
  compactHpOnly = false,
): CardInPlayHud {
  const card = catalog[entity.print];
  const baseHp = card?.hp ?? entity.hp;

  let hpBonus = 0;
  const energyCodes: number[] = [];
  let toolCount = 0;

  entity.attachments.forEach((printId, idx) => {
    const role = entity.roles[idx];
    if (role === "pokemon_tool") {
      toolCount += 1;
      hpBonus += Math.max(0, catalog[printId]?.hpBonus ?? 0);
    } else if (role === "basic_energy" || role === "special_energy") {
      const code = catalog[printId]?.attribute ?? 11;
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
