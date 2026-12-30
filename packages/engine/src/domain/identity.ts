import type { CARD_CATEGORIES } from "./constants.js";
/**
 * Core domain identity types aligned with CONTEXT.md and Spec 08/11/12.
 * Pure TypeScript only — zero framework, network, clock, or database dependencies.
 */
export type CardPrintId = string;
export const isCardPrintId = (value: unknown): value is CardPrintId =>
  typeof value === "string" &&
  !value.includes("..") &&
  /^(?:cn:[1-9]\d*|(?:en|ja):[A-Za-z0-9][A-Za-z0-9._-]{0,63})$(?![\s\S])/u.test(value);
declare const identityKind: unique symbol;
type DomainId<Kind extends string> = string & { readonly [identityKind]: Kind };
export type GameplayCardId = DomainId<"GameplayCardId">;
export type CardDefinitionId = DomainId<"CardDefinitionId">;
export type CardInstanceId = DomainId<"CardInstanceId">;
export type InPlayEntityId = DomainId<"InPlayEntityId">;
export type FormId = DomainId<"FormId">;
export type AttachmentId = DomainId<"AttachmentId">;
export type AbilitySlotId = DomainId<"AbilitySlotId">;
export type PrintedCardCategory = (typeof CARD_CATEGORIES)[number];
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

export const Energy = Object.freeze({
  Grass: 1,
  Fire: 2,
  Water: 3,
  Lightning: 4,
  Psychic: 5,
  Fighting: 6,
  Darkness: 7,
  Metal: 8,
  Fairy: 9,
  Dragon: 10,
  Colorless: 11,
} as const satisfies Record<string, EnergyAttributeCode>);

export type EnergyAttributeName =
  "草" | "火" | "水" | "雷" | "超" | "斗" | "恶" | "钢" | "妖" | "龙" | "无色";

export const ENERGY_ATTRIBUTE_BY_CODE: Readonly<Record<EnergyAttributeCode, EnergyAttributeName>> =
  Object.freeze({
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
  });

export interface MatchVersionManifest {
  readonly contentDigest: string;
  readonly engineVersion: string;
  readonly rulesetVersion: string;
  readonly cardSetVersion: string;
  readonly rngVersion: string;
  readonly stateSchemaVersion: string;
  readonly protocolVersion: string;
}

export const ENGINE_VERSION = "0.6.0";
