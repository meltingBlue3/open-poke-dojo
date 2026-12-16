/**
 * Core domain identity types aligned with CONTEXT.md and Spec 08/11/12.
 * Pure TypeScript only — zero framework, network, clock, or database dependencies.
 */

export type CardPrintId = number;
export type GameplayCardId = string;
export type CardDefinitionId = string;
export type CardInstanceId = string;
export type InPlayEntityId = string;
export type FormId = string;
export type AttachmentId = string;
export type AbilitySlotId = string;

export type PrintedCardCategory = "pokemon" | "trainer" | "energy";

export type CurrentRole =
  "pokemon" | "trainer" | "basic_energy" | "special_energy" | "pokemon_tool" | "stadium";

export type TrainerSubtype = "supporter" | "item" | "pokemon_tool" | "stadium" | "unclassified";

export type CardSupportStatus =
  | "unorganized"
  | "standardized"
  | "pending_implementation"
  | "implementing"
  | "pending_verification"
  | "supported"
  | "disabled";

export type EnergyAttributeCode = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export type EnergyAttributeName =
  "草" | "火" | "水" | "雷" | "超" | "斗" | "恶" | "钢" | "妖" | "龙" | "无色";

export const ENERGY_ATTRIBUTE_BY_CODE: Readonly<Record<EnergyAttributeCode, EnergyAttributeName>> =
  {
    1: "草",
    2: "火",
    3: "水",
    4: "雷",
    5: "超",
    6: "斗",
    7: "恶",
    8: "钢",
    9: "妖",
    10: "龙",
    11: "无色",
  };

export interface MatchVersionManifest {
  readonly engineVersion: string;
  readonly rulesetVersion: string;
  readonly cardSetVersion: string;
  readonly rngVersion: string;
  readonly stateSchemaVersion: string;
  readonly protocolVersion: string;
}

export const ENGINE_VERSION = "0.1.0-stage0";
