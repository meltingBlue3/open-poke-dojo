import type { FrozenSourceRowId } from "./types-source.js";
import type { TrainerSubtype } from "@open-poke-dojo/engine";
import type { RawSlotKind, ParsedDamage, RuleSignalId } from "./types-facts.js";

export interface ReverseDependencyEdge {
  readonly factKind:
    | "card_name"
    | "trainer_subtype"
    | "retreat_cost"
    | "hp"
    | "rule_signal"
    | "granted_power"
    | "multi_text_parent"
    | "raw_slot"
    | "predicate"
    | "decision"
    | "attribute";
  readonly factKey: string;
  readonly sourcePrintId: FrozenSourceRowId;
  readonly readerKind: string;
  readonly readerRef: string;
  readonly readerPrintId?: FrozenSourceRowId;
  readonly readerSlotKey?: string;
  readonly condition?: string;
}

export interface CatalogSummary {
  readonly byKind: Record<
    RawSlotKind,
    {
      readonly slotRefs: number;
      readonly distinctCatalogKeys: number;
      readonly printCount: number;
      readonly rawNameCount: number;
    }
  >;
  readonly totalSlotRefs: number;
  readonly totalExactCatalogPositions: number;
  readonly totalPrints: number;
  readonly totalRawNames: number;
  readonly totalLooseNames: number;
  readonly trainerSubtypeCounts: Record<TrainerSubtype, number>;
  readonly trainerReclassifiedPrints: readonly FrozenSourceRowId[];
  readonly trainerGluedPrefixPrints: readonly FrozenSourceRowId[];
  readonly trainerLegacyBodyPairs: number;
  readonly trainerCleanBodyPairs: number;
  readonly basicEnergyCounts: {
    readonly total: number;
    readonly rawAttribute: number;
    readonly derivedByName: number;
    readonly conflict: number;
  };
  readonly attackTextlessBreakdown: {
    readonly numericWithCost: number;
    readonly numericMissingCost: number;
    readonly placeholder: number;
    readonly namedNoDamage: number;
  };
  readonly attackDamageBreakdown: Record<ParsedDamage["kind"], number>;
  readonly attackMissingCostTotal: number;
  readonly ruleSignalCounts: Record<
    RuleSignalId,
    { readonly prints: number; readonly names: number }
  >;
  readonly ruleSignalUnion: {
    readonly prints: number;
    readonly names: number;
    readonly multiSignalPrints: number;
    readonly multiSignalNames: number;
  };
  readonly baseFieldAnomalies: {
    readonly partialWeaknessPrints: readonly FrozenSourceRowId[];
    readonly missingRetreatPrints: readonly FrozenSourceRowId[];
    readonly emptyResistanceFormulaPrints: readonly FrozenSourceRowId[];
  };
}

export interface Matrix09Member {
  readonly memberId: string | null;
  readonly parentId: string | null;
  readonly expectedId: string | null;
  readonly refs: readonly string[];
  readonly differences: readonly string[];
  readonly rawDifferences: readonly string[];
}

export interface Matrix09CrossCheck {
  readonly trustedBaseline: boolean;
  readonly matchedMembers: boolean;
  readonly baselineMismatches: readonly string[];
  readonly memberMismatches: readonly string[];
  readonly addedPrints: readonly number[];
  readonly missingPrints: readonly number[];
  readonly slotMembers: Readonly<Record<string, Matrix09Member>>;
  readonly slotsByMember: Readonly<Record<string, readonly string[]>>;
  readonly matchedPrints: boolean;
  readonly matchedTotalSlots: boolean;
  readonly matchedRuleSignalSets: boolean;
  readonly ruleSignalMismatches: readonly string[];
  readonly slotCountMismatches: readonly string[];
  readonly multiTextParentsTotal: number;
  readonly multiTextRepVsDisplayMismatchGroups: number;
  readonly multiTextAffectedPrintsIfParentApplied: number;
}
