import type { CSSProperties } from "react";
import type { CardCatalogEntry } from "@open-poke-dojo/cards";
import type { SpecialStatusKind } from "./StatusBadgeSvg.js";

export type CardDensity = "micro" | "compact" | "medium" | "full";

export interface CardEnergyGroup {
  codes: (number | number[])[];
  label?: string | undefined;
}

export interface CardInPlayHud {
  remainingHp: number;
  maxHp: number;
  hpBonus?: number;
  energyCodes: (number | number[])[];
  energyGroups?: readonly CardEnergyGroup[] | undefined;
  toolCount?: number;
  readonly toolPrints?: number[];
  toolsSuppressed?: boolean;
  statuses?: SpecialStatusKind[];
  evolutionDepth?: number;
  compactHpOnly?: boolean;
}

// Card views do not need a gameplay identity or execution material.
export type CardPresentation = Omit<CardCatalogEntry, "gameplayId">;

export interface CardFaceProps {
  card: CardPresentation;
  width?: number | string;
  density?: CardDensity;
  playable?: boolean;
  selected?: boolean;
  validTarget?: boolean;
  abilityReady?: boolean;
  dimmed?: boolean;
  hud?: CardInPlayHud | undefined;
  separateHpLayer?: boolean;
  artBaseUrl?: string | undefined;
  onClick?: (() => void) | undefined;
  className?: string;
  style?: CSSProperties;
}

export interface TrainerMeta {
  label: string;
  bg: string;
  bar: string;
}

export const STAGE_LABEL: Record<string, string> = {
  basic: "基础",
  stage1: "1阶",
  stage2: "2阶",
  vstar: "VSTAR",
  vmax: "VMAX",
  restored: "复原",
  vunion: "V-UNION",
};

export const TRAINER_META: Record<string, TrainerMeta> = {
  item: { label: "物品", bg: "#E7F2FD", bar: "#2D8AD3" },
  supporter: { label: "支援者", bg: "#FDECE6", bar: "#E05A33" },
  pokemon_tool: { label: "道具", bg: "#EFE8FB", bar: "#7C4DCA" },
  stadium: { label: "竞技场", bg: "#E5F6EE", bar: "#259A6D" },
};

export function getTrainerMeta(subtype?: string): TrainerMeta {
  return TRAINER_META[subtype ?? "item"] ?? TRAINER_META.item!;
}
