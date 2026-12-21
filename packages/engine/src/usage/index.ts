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
