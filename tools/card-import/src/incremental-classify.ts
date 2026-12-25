import { sameCoverage, isReferenceSnapshot } from "./scope.js";
import { decisionDigest } from "./decisions.js";
import { isDeepStrictEqual } from "node:util";
import { buildReverseDependencies, sameDependencies } from "./dependencies.js";
import type { FrozenSourceSnapshot, FrozenRawRecord } from "./types.js";
import type { planAndExecuteIncremental } from "./incremental.js";
type IncrementalParams = Parameters<typeof planAndExecuteIncremental>[0];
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

export function classifyMembership(params: IncrementalParams) {
  const { previous, nextSnapshot, historicalWithdrawnIds } = params;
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

  return {
    prevIds,
    nextIds,
    sameDomain,
    scopeComplete,
    addedPrintIds,
    reappearedPrintIds,
    withdrawnPrintIds,
    absentUnconfirmedPrintIds,
    continuingChangedPrintIds,
    continuingUnchangedPrintIds,
    displayOnlyChangedPrintIds,
  };
}
export type Membership = ReturnType<typeof classifyMembership>;
export function initialReasons(params: IncrementalParams, membership: Membership) {
  const { previous, rulesOrDictionaryChanged } = params;
  const {
    prevIds,
    sameDomain,
    scopeComplete,
    addedPrintIds,
    reappearedPrintIds,
    withdrawnPrintIds,
  } = membership;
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
  return fullRebuildReasons;
}
function rulePayloadMatches(
  prevRec: FrozenRawRecord,
  nextRec: FrozenRawRecord,
  decisions: IncrementalParams["decisions"],
) {
  return (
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
    )
  );
}
function displaysDiffer(prevRec: FrozenRawRecord, nextRec: FrozenRawRecord) {
  return (
    prevRec.row.list_json !== nextRec.row.list_json ||
    prevRec.row.detail_json !== nextRec.row.detail_json ||
    prevRec.row.image_url !== nextRec.row.image_url ||
    prevRec.row.cdn_image_url !== nextRec.row.cdn_image_url ||
    prevRec.row.local_image_path !== nextRec.row.local_image_path ||
    prevRec.row.updated_at !== nextRec.row.updated_at
  );
}
export function classifyChanges(
  params: IncrementalParams,
  membership: Membership,
  fullRebuildReasons: Set<string>,
) {
  const { previous, nextSnapshot, decisions, rulesOrDictionaryChanged } = params;
  const {
    prevIds,
    continuingChangedPrintIds,
    continuingUnchangedPrintIds,
    displayOnlyChangedPrintIds,
  } = membership;
  const env = nextSnapshot.scope;
  const prevEnv = previous.snapshot.scope;
  for (const nextRec of nextSnapshot.records) {
    if (!prevIds.has(nextRec.printId)) continue;
    const prevRec = previous.snapshot.recordById.get(nextRec.printId)!;

    const rulePayloadIdentical = rulePayloadMatches(prevRec, nextRec, decisions);
    const displayChanged = displaysDiffer(prevRec, nextRec);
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
}
