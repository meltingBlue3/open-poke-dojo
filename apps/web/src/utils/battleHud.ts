import type {
  CardEnergyGroup,
  CardInPlayHud,
  CardPresentation,
  SpecialStatusKind,
} from "@open-poke-dojo/ui";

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
  maxHp?: number;
  retreatCost?: number;
  usedAbilityNames?: string[];
  energyUnits: number[][];
  attachmentEnergyUnits?: number[];
  statuses: SpecialStatusKind[];
  cannotAttack?: boolean;
  cannotRetreat?: boolean;
  weaknessOverride?: { attribute: number; factor: number } | null;
  roles: string[];
  forms: number[][];
  attachments: number[];
}

// Live values include conditional Energy and Tool suppression. Printed HP is the baseline for bonuses.
export function buildHudFromProjectedEntity(
  catalog: BattleCatalog,
  entity: ProjectedEntityShape,
  compactHpOnly = false,
  toolsSuppressed = false,
): CardInPlayHud {
  const card = catalog[entity.print];
  const baseHp = card?.hp ?? entity.hp;

  const effectiveMaxHp = entity.maxHp ?? baseHp;
  const hpBonus = effectiveMaxHp - baseHp;
  const toolPrints = entity.attachments.filter((_, i) => entity.roles[i] === "pokemon_tool");
  const toolCount = toolPrints.length;
  const energyCodes = entity.energyUnits.map((unit) => (unit.length === 1 ? unit[0]! : unit));

  const energyGroups: CardEnergyGroup[] = [];
  if (
    entity.attachmentEnergyUnits &&
    entity.attachmentEnergyUnits.length === entity.attachments.length &&
    entity.attachmentEnergyUnits.reduce((acc, n) => acc + n, 0) === energyCodes.length
  ) {
    let cursor = 0;
    for (let i = 0; i < entity.attachments.length; i += 1) {
      const units = entity.attachmentEnergyUnits[i] ?? 0;
      if (units <= 0) continue;
      const codes = energyCodes.slice(cursor, cursor + units);
      cursor += units;
      const attCard = catalog[entity.attachments[i]!];
      const label = attCard
        ? units > 1
          ? `${attCard.name}（1 张 · 提供 ${units} 能量）`
          : attCard.name
        : undefined;
      energyGroups.push(label ? { codes, label } : { codes });
    }
  }

  return {
    remainingHp: entity.hp,
    maxHp: effectiveMaxHp,
    ...(hpBonus > 0 ? { hpBonus } : {}),
    energyCodes,
    ...(energyGroups.length > 0 ? { energyGroups } : {}),
    toolCount,
    ...(toolPrints.length > 0 ? { toolPrints } : {}),
    ...(toolsSuppressed && toolCount > 0 ? { toolsSuppressed: true } : {}),
    statuses: entity.statuses,
    evolutionDepth: entity.forms.length,
    compactHpOnly,
  };
}
