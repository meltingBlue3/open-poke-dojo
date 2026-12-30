import type { FrozenSourceRowId } from "./types-source.js";
import type {
  EnergyAttributeCode,
  EnergyAttributeName,
  PrintedCardCategory,
  TrainerSubtype,
} from "@open-poke-dojo/engine";
import type { MissingnessKind, CodepointSpan, TextSegment } from "./types-source.js";

export type RawSlotKind = "E" | "D" | "F" | "T" | "N" | "B" | "V";

export interface ParsedCost {
  readonly raw: string | null;
  readonly missingness: MissingnessKind;
  readonly positions: readonly string[];
  readonly knownCodes: readonly EnergyAttributeCode[];
  readonly unknownTokens: readonly string[];
  readonly hasTrailingEmpty: boolean;
  readonly hasMixedSentinel: boolean;
  readonly hasCode12: boolean;
  readonly parseComplete: boolean;
}

export interface ParsedDamage {
  readonly raw: string | null;
  readonly missingness: MissingnessKind;
  readonly kind: "number" | "plus" | "times" | "minus" | "sentinel" | "invalid";
  readonly baseValue: number | null;
}

export interface RawSlotRecord {
  readonly slotKey: string;
  readonly printId: FrozenSourceRowId;
  readonly kind: RawSlotKind;
  /** 1-based position in its original source array, or 1 for trainer/energy body. */
  readonly originalOrder: number;
  readonly sourceFieldPath: string;
  readonly rawName: string | null;
  readonly rawText: string | null;
  readonly cost?: ParsedCost;
  readonly damage?: ParsedDamage;
  /** Explicitly retained for source reconciliation only. Never an executable action. */
  readonly disposition?: "non_action";
  readonly textlessSubtype?:
    "numeric_with_cost" | "numeric_missing_cost" | "placeholder" | "named_no_damage";
  readonly powerForm?: "attack" | "feature" | "unknown";
  readonly sentinelRaw?: string | null;
  readonly catalogSignature: string;
  readonly cleanCatalogSignature?: string;
}

export interface GrantEvidence {
  readonly span: CodepointSpan;
  readonly rawText: string;
}

export interface GrantedPowerClue {
  /** A reviewed header has no byte or character range in the original ruleText. */
  readonly adoptedAttack?: { readonly name: string; readonly cost: readonly EnergyAttributeCode[] };
  readonly sourceSlotKey: string;
  readonly authorization: GrantEvidence;
  readonly host: GrantEvidence;
  readonly title: GrantEvidence | null;
  readonly name: GrantEvidence | null;
  readonly symbols: GrantEvidence | null;
  readonly damage: GrantEvidence | null;
  readonly requirements: GrantEvidence | null;
  readonly effect: GrantEvidence | null;
  readonly limit: GrantEvidence | null;
  readonly sharedLimit: "gx" | "vstar" | null;
  readonly printId: FrozenSourceRowId;
  readonly sourcePath: string;
  readonly powerKind: "vstar_attack" | "vstar_feature" | "gx_attack" | "attack" | "other_grant";
  readonly matchedSnippet: string;
}

export type RuleSignalId =
  | "R01"
  | "R02"
  | "R03"
  | "R04"
  | "R05"
  | "R06"
  | "R07"
  | "R08"
  | "R09"
  | "R10"
  | "R11"
  | "R12"
  | "R13"
  | "R14"
  | "R15"
  | "R16"
  | "R17";

export interface RuleSignalHit {
  readonly id: RuleSignalId;
  readonly evidence: readonly string[];
  readonly weakSignal: boolean;
}

export interface TrainerClassificationResult {
  readonly rawCode: string | null;
  readonly rawLabel: string | null;
  readonly rawSubtype: TrainerSubtype;
  readonly adoptedSubtype: TrainerSubtype;
  readonly reclassifiedFromRaw: boolean;
  readonly hasGluedLegacyToolPrefix: boolean;
  readonly matchedBoilerplateIds: readonly string[];
  readonly hasStandardSentence: boolean;
  readonly hasPrismStarBlock: boolean;
  readonly missingProprietaryBody: boolean;
  readonly segments: readonly TextSegment[];
  readonly legacyBodyKey: string;
  readonly cleanBodyKey: string;
  readonly proprietaryText: string;
  readonly conflicts: readonly string[];
}

export interface BaseFacts {
  readonly printedCategory: PrintedCardCategory | "unknown";
  readonly hp: number | null;
  readonly hpMissingness: MissingnessKind;
  readonly attributeCode: EnergyAttributeCode | null;
  readonly attributeName: EnergyAttributeName | null;
  readonly attributeSource: "raw" | "basic_energy_name_map" | "missing" | "conflict";
  readonly evolveText: string | null;
  readonly retreatCost: number | null;
  readonly retreatMissingness: MissingnessKind;
  readonly weaknessType: string | null;
  readonly weaknessFormula: string | null;
  readonly weaknessPairStatus: "complete" | "both_empty" | "partial_anomaly";
  readonly resistanceType: string | null;
  readonly resistanceFormula: string | null;
  readonly resistancePairStatus:
    "complete" | "both_empty" | "partial_anomaly" | "empty_string_formula";
  readonly regulationMarkText: string | null;
  readonly hasTrainerHpClue: boolean;
  readonly currentRoleClues: readonly string[];
}
