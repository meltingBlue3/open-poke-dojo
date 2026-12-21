import type { TransitionReport } from "./transition.js";
import type { IncrementalChangeSet } from "./incremental.js";
import type {
  CardPrintId,
  EnergyAttributeCode,
  EnergyAttributeName,
  PrintedCardCategory,
  TrainerSubtype,
} from "@open-poke-dojo/engine";
import type {
  BatchIntegrityVerdict,
  DataAvailability,
  HandoffGateResult,
  PipelineBatchManifest,
  RunPurpose,
} from "@open-poke-dojo/cards";

export const CLEANING_RULES_VERSION = "13.1.0";
export const CORRECTIONS_SCHEMA_VERSION = "1.1.0";

export type MissingnessKind =
  | "present"
  | "missing_key"
  | "explicit_null"
  | "empty_or_whitespace"
  | "empty_array"
  | "sentinel"
  | "explicit_zero"
  | "not_applicable"
  | "unparseable";

export interface CodepointSpan {
  /** Zero-based inclusive Unicode codepoint offset in decoded raw string. */
  readonly start: number;
  /** Zero-based exclusive Unicode codepoint offset in decoded raw string. */
  readonly end: number;
}

export interface TextSegment {
  readonly span: CodepointSpan;
  readonly role:
    | "proprietary_body"
    | "legacy_tool_attach_boilerplate"
    | "new_tool_boilerplate"
    | "legacy_item_boilerplate"
    | "item_boilerplate"
    | "supporter_boilerplate"
    | "stadium_boilerplate"
    | "prism_star_rule"
    | "separator"
    | "unclassified_residue";
  readonly rawText: string;
  readonly matchedRuleId?: string;
}

export interface FourViewText {
  readonly raw: string;
  readonly codepointLength: number;
  readonly hasZeroWidthFormat: boolean;
  readonly hasLiteralBackslashN: boolean;
  readonly hasRealNewline: boolean;
  readonly looseComparison: string;
  readonly strictComparison: string;
  readonly segments: readonly TextSegment[];
}

export interface RawCardRow {
  readonly id: number;
  readonly name: string | null;
  readonly yoren_code: string | null;
  readonly card_type: string | null;
  readonly commodity_code: string | null;
  readonly image_url: string | null;
  readonly cdn_image_url: string | null;
  readonly list_json: string;
  readonly detail_json: string | null;
  readonly updated_at: string | null;
  readonly local_image_path: string | null;
  /** Optional delivery metadata for idempotent deduplication / slice checks. */
  readonly deliveryCredential?: string;
  readonly sliceId?: string;
}

/** Independent expected membership and input bytes, supplied by the data owner. */
export interface SourceAttestation {
  readonly sourceRevision: string;
  readonly reviewedBy: string;
  readonly printCount: number;
  readonly printIdsSha256: string;
  readonly sevenColumnSha256: string;
  readonly approvedMatrixDiffSha256?: string;
}

export interface SourceScopeDeclaration {
  readonly attestation?: SourceAttestation;
  readonly sourceSystem: string;
  readonly dataset: string;
  readonly region: string;
  readonly language: string;
  readonly scopeKind: "full_snapshot" | "delta_changeset" | "subset_draft";
  readonly expectedSliceIds?: readonly string[];
  readonly receivedSliceIds?: readonly string[];
  readonly expectedCommodities?: readonly string[];
  readonly completeCredential: boolean;
  readonly parentSnapshotId?: string | null;
  readonly withdrawnPrintIds?: readonly number[];
  readonly effectiveAt: string;
}

export interface SnapshotDigests {
  readonly printIdsSha256: string;
  readonly projection09Sha256: string;
  readonly sevenColumnSha256: string;
}

export interface FrozenRawRecord {
  readonly printId: CardPrintId;
  readonly row: RawCardRow;
  readonly parsedList: Record<string, unknown> | null;
  readonly parsedDetail: Record<string, unknown> | null;
  readonly listParseError: string | null;
  readonly detailParseError: string | null;
  readonly crossLocationIssues: readonly string[];
  readonly unknownKeys: readonly string[];
}

export interface FrozenSourceSnapshot {
  readonly sourceSnapshotId: string;
  readonly scope: SourceScopeDeclaration;
  readonly records: readonly FrozenRawRecord[];
  readonly recordById: ReadonlyMap<CardPrintId, FrozenRawRecord>;
  readonly digests: SnapshotDigests;
  readonly batchBlockingErrors: readonly string[];
  readonly deduplicatedDeliveries: readonly number[];
}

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
  readonly printId: CardPrintId;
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
  readonly printId: CardPrintId;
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

export type FindingSeverity =
  "blocking_batch" | "blocking_print" | "review_notice" | "display_only";

export interface Finding {
  readonly findingKey: string;
  readonly printId: CardPrintId;
  readonly slotKey: string | null;
  readonly fieldPath: string;
  readonly code: string;
  readonly severity: FindingSeverity;
  readonly message: string;
  readonly rawValue: unknown;
}

export interface ReviewIssue {
  readonly issueKey: string;
  readonly proposition: string;
  readonly code: string;
  readonly memberPrintIds: readonly CardPrintId[];
  readonly memberSlotKeys: readonly string[];
  readonly findingKeys: readonly string[];
  readonly status: "open" | "resolved_by_decision" | "upstream_fixed" | "rejected_misbound";
}

export type DecisionActionType =
  | "reclassify_trainer_subtype"
  | "interpret_cost_code12"
  | "confirm_zero_cost"
  | "confirm_granted_attack"
  | "supplement_base_field"
  | "bind_effective_text_scope"
  | "keep_raw_and_restrict";

export interface ReviewedIdentity {
  readonly name: string;
  readonly yorenCode: string;
  readonly commodityCode: string;
  readonly collectionNumber: string;
  readonly ruleText?: string;
}
export interface CorrectionDecision {
  readonly decisionId: string;
  readonly revision: number;
  readonly status: "draft" | "approved" | "superseded" | "revoked";
  readonly actionType: DecisionActionType;
  readonly scope: {
    readonly region: string;
    readonly language: string;
    readonly printIds: readonly CardPrintId[];
    readonly slotOrder?: number;
    readonly sourceSystem?: string;
    readonly dataset?: string;
    /** Effective interval [effectiveFrom, effectiveTo), ISO strings. */
    readonly effectiveFrom: string;
    readonly effectiveTo: string | null;
  };
  readonly precondition: {
    readonly expectedCardName?: string;
    readonly expectedCardType?: string;
    readonly fieldPath: string;
    readonly expectedRawValue: string | number | null;
    readonly requireOldToolBoilerplate?: boolean;
    readonly identities?: Readonly<Record<number, ReviewedIdentity>>;
    readonly expectedAttack?: {
      readonly abilityName: string;
      readonly abilityText: string;
      readonly abilityDamage: string;
    };
    readonly expectedMissingness?: MissingnessKind;
  };
  readonly adoptedValue: unknown;
  readonly evidence: string;
  readonly supersedesDecisionId?: string;
}

export type DecisionApplicationOutcome =
  | "applied"
  | "not_needed_upstream_fixed"
  | "invalidated_raw_changed"
  | "rejected_identity_mismatch"
  | "rejected_out_of_effective_window"
  | "rejected_forbidden_scope"
  | "superseded"
  | "conflict_unresolved";

export interface DecisionApplication {
  readonly decisionId: string;
  readonly revision: number;
  readonly printId: CardPrintId;
  readonly slotKey: string | null;
  readonly outcome: DecisionApplicationOutcome;
  readonly fieldPath: string;
  readonly rawValue: unknown;
  readonly adoptedValue?: unknown;
  readonly evidence: string;
  readonly reason: string;
}

export interface NormalizedPrintArchive {
  readonly printId: CardPrintId;
  readonly rawName: string;
  readonly looseName: string;
  readonly yorenCode: string | null;
  readonly commodityCode: string | null;
  readonly collectionNumber: string | null;
  readonly nameSamePokemonId: string | null;
  readonly baseFacts: BaseFacts;
  readonly rawSlots: readonly RawSlotRecord[];
  readonly trainer?: TrainerClassificationResult;
  readonly grantedPowers: readonly GrantedPowerClue[];
  readonly ruleSignals: readonly RuleSignalHit[];
  readonly findings: readonly Finding[];
  readonly decisionApplications: readonly DecisionApplication[];
  readonly resolvedFindingKeys: readonly string[];
  readonly decisionInputDigest: string;
  readonly reviewContext: string;
  readonly dataAvailability: DataAvailability;
  readonly availabilityBlockers: readonly string[];
  /** Display-only metadata kept separate from rule-relevant facts (P04). */
  readonly displayMetadata: {
    readonly imageUrl: string | null;
    readonly cdnImageUrl: string | null;
    readonly localImagePath: string | null;
    readonly updatedAt: string | null;
  };
}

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
  readonly sourcePrintId: CardPrintId;
  readonly readerKind: string;
  readonly readerRef: string;
  readonly readerPrintId?: CardPrintId;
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
  readonly trainerReclassifiedPrints: readonly CardPrintId[];
  readonly trainerGluedPrefixPrints: readonly CardPrintId[];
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
    readonly partialWeaknessPrints: readonly CardPrintId[];
    readonly missingRetreatPrints: readonly CardPrintId[];
    readonly emptyResistanceFormulaPrints: readonly CardPrintId[];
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

export interface RunIdentities {
  readonly sourceSnapshotId: string;
  readonly targetMaterialId: string;
  readonly executionPlanId: string;
  readonly attemptId: string;
  readonly confirmedBatchId: string | null;
}

export interface VerificationReport {
  readonly transition: TransitionReport;
  readonly predecessorManifestSha256: string | null;
  readonly strategy: "full" | "incremental";
  readonly differences: readonly string[];
  readonly recomputed: readonly number[];
  readonly reused: readonly number[];
  readonly affected: readonly number[];
  readonly changeSet: IncrementalChangeSet | null;
  readonly matrixDiffSha256: string | null;
  readonly expectedDependenciesSha256: string;
  readonly expectedFragmentsSha256: string;
}

export interface PipelineResult {
  readonly decisions: readonly CorrectionDecision[];
  readonly dictionaryDigest: string;
  readonly verification: VerificationReport;
  readonly identities: RunIdentities;
  readonly purpose: RunPurpose;
  readonly snapshot: FrozenSourceSnapshot;
  readonly archives: readonly NormalizedPrintArchive[];
  readonly archiveById: ReadonlyMap<CardPrintId, NormalizedPrintArchive>;
  readonly catalog: CatalogSummary;
  readonly issues: readonly ReviewIssue[];
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
  readonly matrix09Check: Matrix09CrossCheck | null;
  readonly batchIntegrity: BatchIntegrityVerdict;
  readonly gates: readonly HandoffGateResult[];
  readonly manifest: PipelineBatchManifest;
  readonly canHandoff: boolean;
}
