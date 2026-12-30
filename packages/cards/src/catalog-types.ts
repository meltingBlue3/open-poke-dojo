import type { CardDefinition } from "@open-poke-dojo/engine";
export type Format = string;
export type FormatAudience = "public" | "internal";
export interface FormatInfo {
  id: Format;
  name: string;
  shortName?: string;
  eraId?: string;
  startsOn?: string;
  legalMarks?: string[];
  toolsAreItems?: boolean;
  audience?: FormatAudience;
}
export interface CardCatalogEntry {
  printId: string;
  artPrintId?: string | null;
  showcaseOrder?: number;
  gameplayId: string;
  name: string;
  category: CardDefinition["category"];
  subtype?: string;
  attribute?: number;
  stage?: string;
  hp?: number;
  retreat?: number;
  formats: Format[];
  ruleTags: string[];
  setCode: string;
  productAliases?: string[];
  collectorNumber: string;
  attacksSummary: { id: string; name: string; cost: number[]; damage: number; text: string }[];
  abilitiesSummary: { id: string; name: string; text: string; behavior?: string }[];
  trainerText?: string;
  energyText?: string;
  basic?: boolean;
  hpBonus?: number;
  switchSide?: "self" | "opponent";
  setup?: "second" | "active" | "ban" | "optional";
  accentHex: string;
}
