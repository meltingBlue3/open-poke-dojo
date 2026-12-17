import { sameCoverage, isReferenceSnapshot } from "./scope.js";
import { cleanSinglePrint } from "./cleaning.js";
import { applyDecisionsToPrint, buildReviewIssues, decisionDigest } from "./decisions.js";
import { isDeepStrictEqual } from "node:util";
import {
  buildReverseDependencies,
  dependencyDifferences,
  sameDependencies,
} from "./dependencies.js";
import type {
  CorrectionDecision,
  Matrix09Member,
  ReviewIssue,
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
  readonly fullRebuildReasons: readonly string[];
  readonly affectedReaders: readonly ReverseDependencyEdge[];
  readonly reusedPrintIds: readonly number[];
}

export interface EquivalenceReport {
  readonly equivalent: boolean;
  readonly firstDifference: string | null;
  readonly differences: readonly string[];
}

function complete(snapshot: FrozenSourceSnapshot): boolean {
  return (
    snapshot.scope.scopeKind === "full_snapshot" &&
    snapshot.scope.completeCredential &&
    snapshot.batchBlockingErrors.length === 0 &&
    (snapshot.scope.attestation !== undefined || isReferenceSnapshot(snapshot))
  );
}

const displayJsonKeys = new Set(["imgUrl", "cdnImgUrl", "commodityCodeImgUrl"]);
// Only these top-level image references are presentation fields. Invalid JSON and
// similarly named nested fields retain byte-sensitive comparison.
function sameRuleJson(
  before: string | null,
  after: string | null,
  oldObject: Record<string, unknown> | null,
  newObject: Record<string, unknown> | null,
): boolean {
  if (before === after) return true;
  if (!oldObject || !newObject) return false;
  const ruleFields = (o: Record<string, unknown>) =>
    Object.entries(o).filter(([k]) => !displayJsonKeys.has(k));
  return (
    [...displayJsonKeys].some((k) => oldObject[k] !== newObject[k]) &&
    isDeepStrictEqual(ruleFields(oldObject), ruleFields(newObject))
  );
}

/**
 * Compute set-level & layered diff between a previous confirmed PipelineResult and a new snapshot,
 * including reverse-dependency propagation (Spec 13 App 5 §2-§3).
 */
export function planAndExecuteIncremental(params: {
  readonly previous: Pick<
    PipelineResult,
    "snapshot" | "archives" | "archiveById" | "matrix09Check" | "reverseDependencies"
  >;
  readonly nextSnapshot: FrozenSourceSnapshot;
  readonly decisions: readonly CorrectionDecision[];
  readonly historicalWithdrawnIds?: ReadonlySet<number>;
  readonly rulesOrDictionaryChanged?: boolean;
  readonly slotMembers?: Readonly<Record<string, Matrix09Member>>;
}): {
  readonly archives: readonly NormalizedPrintArchive[];
  readonly changes: IncrementalChangeSet;
  readonly issues: readonly ReviewIssue[];
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
} {
  const { previous, nextSnapshot, decisions, historicalWithdrawnIds, rulesOrDictionaryChanged } =
    params;

  const prevIds = new Set(previous.snapshot.records.map((r) => r.printId));
  const nextIds = new Set(nextSnapshot.records.map((r) => r.printId));
  const sameDomain = sameCoverage(previous.snapshot.scope, nextSnapshot.scope);
  const scopeComplete = sameDomain && complete(previous.snapshot) && complete(nextSnapshot);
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
      if (scopeComplete) {
        withdrawnPrintIds.push(id);
      } else {
        absentUnconfirmedPrintIds.push(id);
      }
    }
  }

  const env = nextSnapshot.scope;
  const prevEnv = previous.snapshot.scope;
  const fullRebuildReasons = new Set<string>();
  if (rulesOrDictionaryChanged) fullRebuildReasons.add("rules_or_dictionary_changed");
  if (!scopeComplete) fullRebuildReasons.add("unconfirmed_input");
  if (!sameDomain) fullRebuildReasons.add("environment_changed");
  if (
    previous.archives.length !== prevIds.size ||
    previous.archiveById.size !== prevIds.size ||
    previous.archives.some(
      (a) => !prevIds.has(a.printId) || previous.archiveById.get(a.printId) !== a,
    )
  )
    fullRebuildReasons.add("invalid_previous_archive_index");
  if (
    !sameDependencies(
      buildReverseDependencies(previous.archives, previous.matrix09Check?.slotMembers),
      previous.reverseDependencies,
    )
  )
    fullRebuildReasons.add("invalid_previous_dependencies");
  if (addedPrintIds.length || reappearedPrintIds.length || withdrawnPrintIds.length)
    fullRebuildReasons.add("membership_change_unbounded_predicates");
  for (const nextRec of nextSnapshot.records) {
    if (!prevIds.has(nextRec.printId)) continue;
    const prevRec = previous.snapshot.recordById.get(nextRec.printId)!;

    const rulePayloadIdentical =
      prevRec.row.name === nextRec.row.name &&
      prevRec.row.yoren_code === nextRec.row.yoren_code &&
      prevRec.row.card_type === nextRec.row.card_type &&
      prevRec.row.commodity_code === nextRec.row.commodity_code &&
      sameRuleJson(
        prevRec.row.list_json,
        nextRec.row.list_json,
        prevRec.parsedList,
        nextRec.parsedList,
      ) &&
      sameRuleJson(
        prevRec.row.detail_json,
        nextRec.row.detail_json,
        prevRec.parsedDetail,
        nextRec.parsedDetail,
      ) &&
      !decisions.some(
        (d) =>
          d.scope.printIds.includes(nextRec.printId) &&
          d.precondition.fieldPath.startsWith("detail.") &&
          displayJsonKeys.has(d.precondition.fieldPath.slice(7)) &&
          prevRec.row.detail_json !== nextRec.row.detail_json,
      );

    const displayChanged =
      prevRec.row.list_json !== nextRec.row.list_json ||
      prevRec.row.detail_json !== nextRec.row.detail_json ||
      prevRec.row.image_url !== nextRec.row.image_url ||
      prevRec.row.cdn_image_url !== nextRec.row.cdn_image_url ||
      prevRec.row.local_image_path !== nextRec.row.local_image_path ||
      prevRec.row.updated_at !== nextRec.row.updated_at;

    const archive = previous.archiveById.get(nextRec.printId);
    const decisionChanged =
      archive?.decisionInputDigest !== decisionDigest(nextRec.printId, decisions);
    const effectiveChanged =
      prevEnv.effectiveAt !== env.effectiveAt &&
      decisions.some((d) => d.scope.printIds.includes(nextRec.printId));
    if (!rulePayloadIdentical) {
      // Without approved definition references a text / classification change can affect
      // exclusions and aggregate predicates even on cards outside the current index.
      fullRebuildReasons.add("source_change_unbounded_predicates");
    }
    if (!rulePayloadIdentical || decisionChanged || effectiveChanged || rulesOrDictionaryChanged) {
      continuingChangedPrintIds.push(nextRec.printId);
    } else if (displayChanged) {
      displayOnlyChangedPrintIds.push(nextRec.printId);
      continuingUnchangedPrintIds.push(nextRec.printId);
    } else {
      continuingUnchangedPrintIds.push(nextRec.printId);
    }
  }

  const dirtySeeds = new Set([
    ...addedPrintIds,
    ...reappearedPrintIds,
    ...withdrawnPrintIds,
    ...absentUnconfirmedPrintIds,
    ...continuingChangedPrintIds,
  ]);
  const impactedNames = new Set<string>();
  for (const id of dirtySeeds) {
    for (const snapshot of [previous.snapshot, nextSnapshot]) {
      const name = snapshot.recordById.get(id)?.row.name;
      if (name) impactedNames.add(name);
    }
  }
  const affectedByReverseDeps = new Set<number>();
  const affectedReaders: ReverseDependencyEdge[] = [];
  // Read old predicate edges before discarding withdrawn members. Newly added
  // readers are themselves seeds and appear in the rebuilt target index.
  if (dirtySeeds.size || fullRebuildReasons.size) {
    for (const edge of previous.reverseDependencies) {
      if (
        edge.factKind === "predicate" ||
        (edge.factKind === "card_name" && impactedNames.has(edge.factKey)) ||
        dirtySeeds.has(edge.sourcePrintId)
      ) {
        affectedReaders.push(edge);
        const id = edge.readerPrintId ?? edge.sourcePrintId;
        if (!dirtySeeds.has(id) && nextIds.has(id)) affectedByReverseDeps.add(id);
      }
    }
  }
  if (fullRebuildReasons.size)
    for (const id of nextIds) if (!dirtySeeds.has(id)) affectedByReverseDeps.add(id);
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

  const reverseDependencies = buildReverseDependencies(archives, params.slotMembers);
  for (const edge of reverseDependencies)
    if (dirtySeeds.has(edge.sourcePrintId)) affectedReaders.push(edge);
  return {
    archives,
    issues: buildReviewIssues(archives),
    reverseDependencies,
    changes: {
      fullRebuildReasons: [...fullRebuildReasons],
      affectedReaders,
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

  if (fullById.size !== fullArchives.length || incById.size !== incArchives.length)
    differences.push("duplicate_archive_id");
  for (const [id, fa] of fullById) {
    const ia = incById.get(id);
    if (!ia) {
      differences.push(`missing_print_in_incremental: ${id}`);
      continue;
    }
    if (!isDeepStrictEqual(fa, ia)) {
      const field = (Object.keys(fa) as (keyof NormalizedPrintArchive)[]).find(
        (k) => !isDeepStrictEqual(fa[k], ia[k]),
      );
      differences.push(
        `rule_fact_diff_on_print: ${id} (${fa.rawName}) ${field ?? "extra_field"} full=${JSON.stringify(field ? fa[field] : fa)} incremental=${JSON.stringify(field ? ia[field] : ia)}`,
      );
    }
  }
  for (const id of incById.keys()) {
    if (!fullById.has(id)) differences.push(`extra_print_in_incremental: ${id}`);
  }

  for (const difference of dependencyDifferences(fullReverseDeps, incReverseDeps))
    differences.push(difference);
  return {
    equivalent: differences.length === 0,
    firstDifference: differences[0] ?? null,
    differences,
  };
}

export * from "./handoff.js";
