import type { FrozenSourceRowId } from "./types-source.js";
import type { DataAvailability } from "@open-poke-dojo/cards";
import type { MissingnessKind } from "./types-source.js";
import type {
  BaseFacts,
  RawSlotRecord,
  TrainerClassificationResult,
  GrantedPowerClue,
  RuleSignalHit,
} from "./types-facts.js";

export type FindingSeverity =
  "blocking_batch" | "blocking_print" | "review_notice" | "display_only";

export interface Finding {
  readonly findingKey: string;
  readonly printId: FrozenSourceRowId;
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
  readonly memberPrintIds: readonly FrozenSourceRowId[];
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
    readonly printIds: readonly FrozenSourceRowId[];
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
  readonly printId: FrozenSourceRowId;
  readonly slotKey: string | null;
  readonly outcome: DecisionApplicationOutcome;
  readonly fieldPath: string;
  readonly rawValue: unknown;
  readonly adoptedValue?: unknown;
  readonly evidence: string;
  readonly reason: string;
}

export interface NormalizedPrintArchive {
  readonly printId: FrozenSourceRowId;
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
