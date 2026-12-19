import type { CardDefinition } from "@open-poke-dojo/engine";
export type Format = "standard" | "expanded";
export interface CardCatalogEntry {
  printId: number;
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
  collectorNumber: string;
  attacksSummary: { id: string; name: string; cost: number[]; damage: number; text: string }[];
  abilitiesSummary: { id: string; name: string; text: string }[];
  trainerText?: string;
  accentHex: string;
}
