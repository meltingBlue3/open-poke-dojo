import {
  classifyMembership,
  initialReasons,
  classifyChanges,
  type Membership,
} from "./incremental-classify.js";
import { cleanSinglePrint } from "./cleaning.js";
import { applyDecisionsToPrint, buildReviewIssues } from "./decisions.js";
import { isDeepStrictEqual } from "node:util";
import { buildReverseDependencies, dependencyDifferences } from "./dependencies.js";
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

type IncrementalParams = {
  readonly previous: Pick<
    PipelineResult,
    "snapshot" | "archives" | "archiveById" | "matrix09Check" | "reverseDependencies"
  >;
  readonly nextSnapshot: FrozenSourceSnapshot;
  readonly decisions: readonly CorrectionDecision[];
  readonly historicalWithdrawnIds?: ReadonlySet<number>;
  readonly rulesOrDictionaryChanged?: boolean;
  readonly slotMembers?: Readonly<Record<string, Matrix09Member>>;
};
function propagate(
  params: IncrementalParams,
  membership: Membership,
  fullRebuildReasons: Set<string>,
) {
  const { previous, nextSnapshot } = params;
  const {
    nextIds,
    addedPrintIds,
    reappearedPrintIds,
    withdrawnPrintIds,
    absentUnconfirmedPrintIds,
    continuingChangedPrintIds,
  } = membership;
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
  return { dirtySeeds, affectedByReverseDeps, affectedReaders };
}
function rebuild(
  params: IncrementalParams,
  dirtySeeds: Set<number>,
  affectedByReverseDeps: Set<number>,
) {
  const { previous, nextSnapshot, decisions } = params;
  const env = nextSnapshot.scope;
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

  return { archives, recomputedPrintIds, reusedPrintIds };
}
export function planAndExecuteIncremental(params: IncrementalParams): {
  readonly archives: readonly NormalizedPrintArchive[];
  readonly changes: IncrementalChangeSet;
  readonly issues: readonly ReviewIssue[];
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
} {
  const membership = classifyMembership(params);
  const fullRebuildReasons = initialReasons(params, membership);
  classifyChanges(params, membership, fullRebuildReasons);
  const { dirtySeeds, affectedByReverseDeps, affectedReaders } = propagate(
    params,
    membership,
    fullRebuildReasons,
  );
  const { archives, recomputedPrintIds, reusedPrintIds } = rebuild(
    params,
    dirtySeeds,
    affectedByReverseDeps,
  );
  const {
    addedPrintIds,
    reappearedPrintIds,
    withdrawnPrintIds,
    absentUnconfirmedPrintIds,
    continuingChangedPrintIds,
    continuingUnchangedPrintIds,
    displayOnlyChangedPrintIds,
  } = membership;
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
