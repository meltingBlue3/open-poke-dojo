import type { PipelineBatchManifest } from "@open-poke-dojo/cards";
import { cleanSinglePrint } from "./cleaning.js";
import { applyDecisionsToPrint } from "./decisions.js";
import { sha256Hex } from "./snapshot.js";
import type {
  CorrectionDecision,
  FrozenSourceSnapshot,
  NormalizedPrintArchive,
  PipelineResult,
  ReverseDependencyEdge,
} from "./types.js";

export interface IncrementalChangeSet {
  readonly addedPrintIds: readonly number[];
  readonly reappearedPrintIds: readonly number[];
  readonly withdrawnPrintIds: readonly number[];
  readonly absentUnconfirmedPrintIds: readonly number[];
  readonly continuingChangedPrintIds: readonly number[];
  readonly continuingUnchangedPrintIds: readonly number[];
  readonly displayOnlyChangedPrintIds: readonly number[];
  readonly affectedByReverseDepsPrintIds: readonly number[];
  readonly recomputedPrintIds: readonly number[];
  readonly reusedPrintIds: readonly number[];
}

export interface EquivalenceReport {
  readonly equivalent: boolean;
  readonly firstDifference: string | null;
  readonly differences: readonly string[];
}

function stableRuleFactsDigest(arch: NormalizedPrintArchive): string {
  // Excludes displayMetadata (P04) and execution timestamps so rule-fact equivalence is pure.
  return sha256Hex(
    JSON.stringify({
      printId: arch.printId,
      rawName: arch.rawName,
      looseName: arch.looseName,
      yorenCode: arch.yorenCode,
      commodityCode: arch.commodityCode,
      collectionNumber: arch.collectionNumber,
      nameSamePokemonId: arch.nameSamePokemonId,
      baseFacts: arch.baseFacts,
      rawSlots: arch.rawSlots,
      trainer: arch.trainer ?? null,
      grantedPowers: arch.grantedPowers,
      ruleSignals: arch.ruleSignals,
      findings: arch.findings,
      decisionApplications: arch.decisionApplications,
      dataAvailability: arch.dataAvailability,
      availabilityBlockers: arch.availabilityBlockers,
    }),
  );
}

/**
 * Compute set-level & layered diff between a previous confirmed PipelineResult and a new snapshot,
 * including reverse-dependency propagation (Spec 13 App 5 §2-§3).
 */
export function planAndExecuteIncremental(params: {
  readonly previous: PipelineResult;
  readonly nextSnapshot: FrozenSourceSnapshot;
  readonly decisions: readonly CorrectionDecision[];
  readonly historicalWithdrawnIds?: ReadonlySet<number>;
  readonly rulesOrDictionaryChanged?: boolean;
}): {
  readonly archives: readonly NormalizedPrintArchive[];
  readonly changes: IncrementalChangeSet;
} {
  const { previous, nextSnapshot, decisions, historicalWithdrawnIds, rulesOrDictionaryChanged } =
    params;

  const prevIds = new Set(previous.snapshot.records.map((r) => r.printId));
  const nextIds = new Set(nextSnapshot.records.map((r) => r.printId));
  const declaredWithdrawn = new Set(nextSnapshot.scope.withdrawnPrintIds ?? []);
  const scopeComplete = nextSnapshot.batchBlockingErrors.length === 0;

  const addedPrintIds: number[] = [];
  const reappearedPrintIds: number[] = [];
  const withdrawnPrintIds: number[] = [];
  const absentUnconfirmedPrintIds: number[] = [];
  const continuingChangedPrintIds: number[] = [];
  const continuingUnchangedPrintIds: number[] = [];
  const displayOnlyChangedPrintIds: number[] = [];

  for (const id of nextIds) {
    if (!prevIds.has(id)) {
      if (historicalWithdrawnIds?.has(id)) {
        reappearedPrintIds.push(id);
      } else {
        addedPrintIds.push(id);
      }
    }
  }

  for (const id of prevIds) {
    if (!nextIds.has(id)) {
      if (
        scopeComplete &&
        (declaredWithdrawn.has(id) || nextSnapshot.scope.scopeKind === "full_snapshot")
      ) {
        withdrawnPrintIds.push(id);
      } else {
        absentUnconfirmedPrintIds.push(id);
      }
    }
  }

  // Index decisions by printId to detect decision/effectiveAt changes even when raw row is unchanged
  const prevDecSigByPrint = new Map<number, string>();
  for (const a of previous.archives) {
    prevDecSigByPrint.set(a.printId, JSON.stringify(a.decisionApplications));
  }

  for (const nextRec of nextSnapshot.records) {
    if (!prevIds.has(nextRec.printId)) continue;
    const prevRec = previous.snapshot.recordById.get(nextRec.printId)!;

    const rulePayloadIdentical =
      prevRec.row.name === nextRec.row.name &&
      prevRec.row.yoren_code === nextRec.row.yoren_code &&
      prevRec.row.card_type === nextRec.row.card_type &&
      prevRec.row.commodity_code === nextRec.row.commodity_code &&
      prevRec.row.list_json === nextRec.row.list_json &&
      prevRec.row.detail_json === nextRec.row.detail_json;

    const displayChanged =
      prevRec.row.image_url !== nextRec.row.image_url ||
      prevRec.row.cdn_image_url !== nextRec.row.cdn_image_url ||
      prevRec.row.local_image_path !== nextRec.row.local_image_path ||
      prevRec.row.updated_at !== nextRec.row.updated_at;

    const targetedByDecision = decisions.some((d) => d.scope.printIds.includes(nextRec.printId));
    const effectiveChanged = previous.snapshot.scope.effectiveAt !== nextSnapshot.scope.effectiveAt;

    if (
      !rulePayloadIdentical ||
      rulesOrDictionaryChanged ||
      (targetedByDecision && effectiveChanged)
    ) {
      continuingChangedPrintIds.push(nextRec.printId);
    } else if (displayChanged) {
      displayOnlyChangedPrintIds.push(nextRec.printId);
      continuingUnchangedPrintIds.push(nextRec.printId);
    } else {
      continuingUnchangedPrintIds.push(nextRec.printId);
    }
  }

  // Reverse dependency propagation: find prints sharing card_name or impacted groups with changed/added prints
  const dirtySeeds = new Set<number>([
    ...addedPrintIds,
    ...reappearedPrintIds,
    ...continuingChangedPrintIds,
  ]);
  const impactedNames = new Set<string>();
  for (const id of dirtySeeds) {
    const rec = nextSnapshot.recordById.get(id);
    if (rec?.row.name) impactedNames.add(rec.row.name);
    const prevRec = previous.snapshot.recordById.get(id);
    if (prevRec?.row.name) impactedNames.add(prevRec.row.name);
  }
  const affectedByReverseDeps = new Set<number>();
  for (const edge of previous.reverseDependencies) {
    if (edge.factKind === "card_name" && impactedNames.has(edge.factKey)) {
      if (!dirtySeeds.has(edge.sourcePrintId) && nextIds.has(edge.sourcePrintId)) {
        affectedByReverseDeps.add(edge.sourcePrintId);
      }
    }
  }

  const env = {
    region: nextSnapshot.scope.region,
    language: nextSnapshot.scope.language,
    effectiveAt: nextSnapshot.scope.effectiveAt,
  };

  const archives: NormalizedPrintArchive[] = [];
  const recomputedPrintIds: number[] = [];
  const reusedPrintIds: number[] = [];

  for (const rec of nextSnapshot.records) {
    const mustRecompute =
      dirtySeeds.has(rec.printId) ||
      affectedByReverseDeps.has(rec.printId) ||
      !previous.archiveById.has(rec.printId);

    if (mustRecompute) {
      const cleaned = cleanSinglePrint(rec);
      const arch = applyDecisionsToPrint(rec, cleaned, decisions, env);
      archives.push(arch);
      recomputedPrintIds.push(rec.printId);
    } else {
      const prevArch = previous.archiveById.get(rec.printId)!;
      // Preserve updated displayMetadata without recomputing rule facts (P04)
      archives.push({
        ...prevArch,
        displayMetadata: {
          imageUrl: rec.row.image_url,
          cdnImageUrl: rec.row.cdn_image_url,
          localImagePath: rec.row.local_image_path,
          updatedAt: rec.row.updated_at,
        },
      });
      reusedPrintIds.push(rec.printId);
    }
  }

  return {
    archives,
    changes: {
      addedPrintIds: addedPrintIds.sort((a, b) => a - b),
      reappearedPrintIds: reappearedPrintIds.sort((a, b) => a - b),
      withdrawnPrintIds: withdrawnPrintIds.sort((a, b) => a - b),
      absentUnconfirmedPrintIds: absentUnconfirmedPrintIds.sort((a, b) => a - b),
      continuingChangedPrintIds: continuingChangedPrintIds.sort((a, b) => a - b),
      continuingUnchangedPrintIds: continuingUnchangedPrintIds.sort((a, b) => a - b),
      displayOnlyChangedPrintIds: displayOnlyChangedPrintIds.sort((a, b) => a - b),
      affectedByReverseDepsPrintIds: [...affectedByReverseDeps].sort((a, b) => a - b),
      recomputedPrintIds: recomputedPrintIds.sort((a, b) => a - b),
      reusedPrintIds: reusedPrintIds.sort((a, b) => a - b),
    },
  };
}

/**
 * Independent Full vs Incremental equivalence verification (Spec 13 App 5 §4 & P38).
 * Compares member archives AND reverse dependency edges — never stats alone.
 */
export function compareFullAndIncremental(
  fullArchives: readonly NormalizedPrintArchive[],
  fullReverseDeps: readonly ReverseDependencyEdge[],
  incArchives: readonly NormalizedPrintArchive[],
  incReverseDeps: readonly ReverseDependencyEdge[],
): EquivalenceReport {
  const differences: string[] = [];

  if (fullArchives.length !== incArchives.length) {
    differences.push(
      `archive_count_diff: full=${fullArchives.length} vs incremental=${incArchives.length}`,
    );
  }

  const fullById = new Map(fullArchives.map((a) => [a.printId, a]));
  const incById = new Map(incArchives.map((a) => [a.printId, a]));

  for (const [id, fa] of fullById) {
    const ia = incById.get(id);
    if (!ia) {
      differences.push(`missing_print_in_incremental: ${id}`);
      continue;
    }
    if (stableRuleFactsDigest(fa) !== stableRuleFactsDigest(ia)) {
      differences.push(`rule_fact_diff_on_print: ${id} (${fa.rawName})`);
    }
  }
  for (const id of incById.keys()) {
    if (!fullById.has(id)) differences.push(`extra_print_in_incremental: ${id}`);
  }

  // Compare reverse dependency sets (catches P38 where counts match but one reader edge is dropped!)
  const edgeKey = (e: ReverseDependencyEdge): string =>
    `${e.factKind}|${e.factKey}|${e.sourcePrintId}|${e.readerKind}|${e.readerRef}`;
  const fullEdgeSet = new Set(fullReverseDeps.map(edgeKey));
  const incEdgeSet = new Set(incReverseDeps.map(edgeKey));

  for (const k of fullEdgeSet) {
    if (!incEdgeSet.has(k)) differences.push(`missing_reverse_dependency: ${k}`);
  }
  for (const k of incEdgeSet) {
    if (!fullEdgeSet.has(k)) differences.push(`extra_reverse_dependency: ${k}`);
  }

  return {
    equivalent: differences.length === 0,
    firstDifference: differences[0] ?? null,
    differences,
  };
}

/**
 * Stage 8: Atomic Handoff Store implementing:
 * - Predecessor CAS concurrency protection (P35)
 * - Idempotent handoff ack recovery (P36)
 * - Snapshot-isolated reader handles (P37)
 * - Auditable rollback preserving active match bindings (P39)
 * - Validation-only isolation & completeness guard (P40)
 */
export interface HandoffRecord {
  readonly handoffId: string;
  readonly batchId: string;
  readonly predecessorBatchId: string | null;
  readonly manifest: PipelineBatchManifest;
  readonly archives: readonly NormalizedPrintArchive[];
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
  readonly kind: "normal" | "rollback";
  readonly rolledBackFromBatchId?: string;
  readonly confirmedAt: string;
}

export interface HandoffAttemptResult {
  readonly status:
    | "confirmed"
    | "idempotent_replay"
    | "rejected_stale_predecessor"
    | "rejected_validation_only"
    | "rejected_incomplete_gates";
  readonly record?: HandoffRecord;
  readonly reason: string;
}

export class AtomicHandoffStore {
  private currentBatchId: string | null = null;
  private readonly recordsByBatchId = new Map<string, HandoffRecord>();
  private readonly recordsByHandoffId = new Map<string, HandoffRecord>();
  private readonly history: HandoffRecord[] = [];
  private readonly activeMatchBindings = new Map<string, string>();

  getCurrentBatchId(): string | null {
    return this.currentBatchId;
  }

  getHistory(): readonly HandoffRecord[] {
    return [...this.history];
  }

  /** Simulate an active match locking an immutable batch/content revision at match start (P39). */
  lockMatchToCurrentBatch(matchId: string): string {
    if (!this.currentBatchId) {
      throw new Error("No confirmed batch available to lock match");
    }
    this.activeMatchBindings.set(matchId, this.currentBatchId);
    return this.currentBatchId;
  }

  getMatchLockedBatch(matchId: string): HandoffRecord | null {
    const batchId = this.activeMatchBindings.get(matchId);
    return batchId ? (this.recordsByBatchId.get(batchId) ?? null) : null;
  }

  /**
   * Snapshot-isolated read handle (P37): once opened, a reader always sees
   * the exact complete batch pinned at open time even if a newer handoff commits mid-read.
   */
  openReadHandle(batchId?: string): HandoffRecord | null {
    const targetId = batchId ?? this.currentBatchId;
    if (!targetId) return null;
    return this.recordsByBatchId.get(targetId) ?? null;
  }

  confirmHandoff(params: {
    readonly handoffId: string;
    readonly result: PipelineResult;
    readonly expectedPredecessorBatchId: string | null;
    readonly confirmedAt: string;
    readonly requireAllArtifactsComplete?: boolean;
  }): HandoffAttemptResult {
    const { handoffId, result, expectedPredecessorBatchId, confirmedAt } = params;

    // P36: Idempotent ack recovery — same handoffId returns original confirmed record without double-switching
    const existing = this.recordsByHandoffId.get(handoffId);
    if (existing) {
      return {
        status: "idempotent_replay",
        record: existing,
        reason: `Handoff ${handoffId} already confirmed as batch ${existing.batchId}`,
      };
    }

    // P40: Validation-only runs can NEVER enter formal handoff
    if (result.purpose !== "formal") {
      return {
        status: "rejected_validation_only",
        reason: "Validation-only candidate cannot be promoted to formal handoff",
      };
    }

    // P40: All 7 gates must pass and artifacts must be complete
    if (!result.canHandoff || params.requireAllArtifactsComplete === false) {
      return {
        status: "rejected_incomplete_gates",
        reason: `Candidate failed handoff gates or is missing dependencies`,
      };
    }

    // P35: Compare-and-swap on predecessorBatchId prevents stale plan overwriting a newer confirmed batch
    if (expectedPredecessorBatchId !== this.currentBatchId) {
      return {
        status: "rejected_stale_predecessor",
        reason: `Expected predecessor ${String(expectedPredecessorBatchId)}, but current is ${String(this.currentBatchId)}`,
      };
    }

    const batchId = result.manifest.batchId;
    const record: HandoffRecord = {
      handoffId,
      batchId,
      predecessorBatchId: this.currentBatchId,
      manifest: result.manifest,
      archives: Object.freeze([...result.archives]),
      reverseDependencies: Object.freeze([...result.reverseDependencies]),
      kind: "normal",
      confirmedAt,
    };

    this.recordsByBatchId.set(batchId, record);
    this.recordsByHandoffId.set(handoffId, record);
    this.history.push(record);
    this.currentBatchId = batchId;

    return {
      status: "confirmed",
      record,
      reason: `Confirmed batch ${batchId}`,
    };
  }

  /**
   * Auditable rollback (P39): creates a NEW handoff record restoring an earlier immutable batch,
   * leaving historical batches and active match bindings untouched.
   */
  rollbackToBatch(params: {
    readonly handoffId: string;
    readonly targetBatchId: string;
    readonly confirmedAt: string;
  }): HandoffAttemptResult {
    const existing = this.recordsByHandoffId.get(params.handoffId);
    if (existing) {
      return {
        status: "idempotent_replay",
        record: existing,
        reason: `Rollback ${params.handoffId} already confirmed`,
      };
    }

    const target = this.recordsByBatchId.get(params.targetBatchId);
    if (!target) {
      return {
        status: "rejected_incomplete_gates",
        reason: `Target batch ${params.targetBatchId} not found in immutable store`,
      };
    }

    const newBatchId = `${target.batchId}-rollback-${this.history.length + 1}`;
    const record: HandoffRecord = {
      handoffId: params.handoffId,
      batchId: newBatchId,
      predecessorBatchId: this.currentBatchId,
      manifest: {
        ...target.manifest,
        batchId: newBatchId,
        predecessorBatchId: this.currentBatchId,
      },
      archives: target.archives,
      reverseDependencies: target.reverseDependencies,
      kind: "rollback",
      ...(this.currentBatchId ? { rolledBackFromBatchId: this.currentBatchId } : {}),
      confirmedAt: params.confirmedAt,
    };

    this.recordsByBatchId.set(newBatchId, record);
    this.recordsByHandoffId.set(params.handoffId, record);
    this.history.push(record);
    this.currentBatchId = newBatchId;

    return {
      status: "confirmed",
      record,
      reason: `Rolled back to immutable snapshot of ${target.batchId} via new handoff ${newBatchId}`,
    };
  }
}
