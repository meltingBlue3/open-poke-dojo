import type { AbilitySlotDefinition } from "../domain/content.js";
export interface Usage {
  attached: boolean;
  retreated: boolean;
  supporterUsed: boolean;
  stadiumPlayed: boolean;
  stadiumUsed?: boolean;
  entityAbilityUsed: string[];
  namedAbilityUsed: string[];
  vstarUsed: boolean;
  gxUsed: boolean;
  vunionAssembled: string[];
  knockoutEffectsUsed?: string[];
}
export const turnUsage = () => ({
  stadiumPlayed: false,
  entityAbilityUsed: [] as string[],
  namedAbilityUsed: [] as string[],
  attached: false,
  retreated: false,
  supporterUsed: false,
});
export const available = (p: Usage, k?: "vstar" | "gx") =>
  !k || !(k === "gx" ? p.gxUsed : p.vstarUsed);

export function abilityAvailable(p: Usage, entityId: string, a: AbilitySlotDefinition) {
  if (!available(p, a.powerKind)) return false;
  if (a.quota === "entity") return !p.entityAbilityUsed.includes(entityId + "/" + a.id);
  return typeof a.quota !== "object" || !p.namedAbilityUsed.includes(a.quota.group);
}
