import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { readConfirmedMaterials, sourceFragments } from "./artifacts.js";
import { evaluateHandoffGates, buildCatalogSummary } from "./reconcile.js";
import { buildReviewIssues } from "./decisions.js";
import { normalEvidence, rollbackEvidence, type HandoffRecord } from "./handoff.js";
import { buildLineage } from "./lineage.js";
import { digest, digestRows } from "./proof.js";
import { SourceScopeSchema } from "./scope.js";
import { deepFreeze, sha256Hex } from "./snapshot.js";

const confirmation = z.string().regex(/^(?:batch|rollback)-[a-f0-9]{40}$/u);
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const printIds = z.array(z.number().int().positive().safe());
const text = z.string().refine((s) => s.trim().length > 0);
const receiptSchema = z.strictObject({
  handoffId: text,
  batchId: confirmation,
  predecessorBatchId: confirmation.nullable(),
  materialBatchId: z.string().regex(/^batch-[a-f0-9]{40}$/u),
  manifestSha256: sha,
  sourceSnapshotId: text,
  scope: SourceScopeSchema,
  kind: z.enum(["normal", "rollback"]),
  confirmedAt: z.string().datetime({ offset: true }),
  reviewer: text,
  reason: text,
  restoredBatchId: confirmation.optional(),
  changes: z.strictObject({
    addedPrintIds: printIds,
    withdrawnPrintIds: printIds,
    changedPrintIds: printIds,
  }),
});

function verifyReceiptKind(
  db: DatabaseSync,
  r: z.infer<typeof receiptSchema>,
  id: string,
  expected: string,
  row: Record<string, SQLOutputValue>,
) {
  if (r.kind === "normal") {
    if (
      r.materialBatchId !== id ||
      r.restoredBatchId !== undefined ||
      digest(["normal", id, r.predecessorBatchId, expected]) !== row.request_digest
    )
      throw Error("Inconsistent normal confirmation");
  } else {
    const key = digest([
      "rollback",
      r.predecessorBatchId,
      r.restoredBatchId,
      expected,
      r.reason,
      r.reviewer,
    ]);
    const target =
      r.restoredBatchId &&
      db
        .prepare("SELECT receipt FROM handoffs WHERE batch_id=? AND seq<?")
        .get(r.restoredBatchId, row.seq!);
    if (
      !target ||
      r.restoredBatchId === r.predecessorBatchId ||
      key !== row.request_digest ||
      id !== "rollback-" + key.slice(0, 40)
    )
      throw Error("Invalid rollback confirmation");
    const old = receiptSchema.parse(JSON.parse(String(target.receipt)));
    if (
      old.batchId !== r.restoredBatchId ||
      old.manifestSha256 !== expected ||
      old.materialBatchId !== r.materialBatchId ||
      old.sourceSnapshotId !== r.sourceSnapshotId ||
      !isDeepStrictEqual(old.scope, r.scope)
    )
      throw Error("Rollback target mismatch");
  }
}
function readReceipt(base: string, id: string, expected: string) {
  const db = new DatabaseSync(join(base, "handoffs.sqlite3"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const row = db
      .prepare("SELECT seq,handoff_id,request_digest,receipt FROM handoffs WHERE batch_id=?")
      .get(id);
    if (!row) throw Error("Missing confirmation: " + id);
    const r = receiptSchema.parse(JSON.parse(String(row.receipt)));
    const previous = db
      .prepare("SELECT batch_id,receipt FROM handoffs WHERE seq<? ORDER BY seq DESC LIMIT 1")
      .get(row.seq!);
    if (
      r.batchId !== id ||
      r.handoffId !== row.handoff_id ||
      r.manifestSha256 !== expected ||
      r.predecessorBatchId !== (previous?.batch_id ?? null)
    )
      throw Error("Confirmation does not match requested identity or predecessor");
    verifyReceiptKind(db, r, id, expected, row);
    const predecessor = previous ? receiptSchema.parse(JSON.parse(String(previous.receipt))) : null;
    if ((predecessor?.batchId ?? null) !== r.predecessorBatchId)
      throw Error("Invalid predecessor receipt");
    // JSON cannot carry an explicit undefined for an optional key.
    return {
      receipt: r as HandoffRecord,
      receiptSha256: sha256Hex(String(row.receipt)),
      predecessor,
    };
  } finally {
    db.close();
  }
}

function verifyMaterials(
  store: string,
  receipt: HandoffRecord,
  predecessor: ReturnType<typeof readReceipt>["predecessor"],
  r: ReturnType<typeof readConfirmedMaterials>,
) {
  const { manifest, snapshot } = r;
  if (
    !manifest.materials ||
    !isDeepStrictEqual(receipt.scope, snapshot.scope) ||
    receipt.sourceSnapshotId !== snapshot.sourceSnapshotId ||
    (receipt.kind === "normal" && receipt.predecessorBatchId !== manifest.predecessorBatchId) ||
    manifest.region !== snapshot.scope.region ||
    manifest.language !== snapshot.scope.language
  )
    throw Error("Receipt does not match material scope");
  if (receipt.kind === "normal") {
    const { reviewer, reason, changes } = receipt;
    if (
      !isDeepStrictEqual({ reviewer, reason, changes }, normalEvidence(r)) ||
      r.verification.predecessorManifestSha256 !== (predecessor?.manifestSha256 ?? null)
    )
      throw Error("Inconsistent normal confirmation evidence");
  } else {
    // A rollback restores old materials. Its delta belongs to the new confirmation,
    // so it can only be checked against the immediately preceding receipt.
    if (!predecessor) throw Error("Missing rollback predecessor");
    const prior = readConfirmedMaterials(
      store,
      predecessor.materialBatchId,
      predecessor.manifestSha256,
      predecessor.batchId,
    );
    if (!isDeepStrictEqual(receipt.changes, rollbackEvidence(prior, r)))
      throw Error("Inconsistent rollback evidence");
  }
  if (
    !isDeepStrictEqual(buildCatalogSummary(r.archives), r.catalog) ||
    !isDeepStrictEqual(buildReviewIssues(r.archives), r.issues)
  )
    throw Error("Inconsistent 06 issues or 07 catalog");
  const gates = evaluateHandoffGates({ ...r, predecessorBatchId: manifest.predecessorBatchId });
  if (gates.batchIntegrity !== "valid" || !isDeepStrictEqual(gates.gates, manifest.gates))
    throw Error("Could not reproduce seven handoff gates");
  if (digestRows(sourceFragments(r)) !== manifest.materials["04-source-fragments.jsonl"])
    throw Error("Cannot reconstruct 04-source-fragments.jsonl");
}
/** An exact, detached spec 13 read. Does not follow the head, mark delivery or create storage. */
export function readConfirmedSource(
  store: string,
  confirmedBatchId: string,
  expectedManifestSha256: string,
) {
  if (
    !store?.trim() ||
    !confirmation.safeParse(confirmedBatchId).success ||
    !sha.safeParse(expectedManifestSha256).success
  )
    throw Error("An explicit store, confirmation and manifest SHA-256 are required");
  const { receipt, receiptSha256, predecessor } = readReceipt(
    store,
    confirmedBatchId,
    expectedManifestSha256,
  );
  const r = readConfirmedMaterials(
    store,
    receipt.materialBatchId,
    expectedManifestSha256,
    confirmedBatchId,
  );
  const { manifest, snapshot } = r;
  verifyMaterials(store, receipt, predecessor, r);
  // Hide mutable Map methods. Recreate a requested 04 row only from already verified,
  // immutable inputs. Subsequent reads never reopen a path.
  deepFreeze(r);
  // Detached archives are already verified and frozen. Bulk fact readers need
  // not reconstruct raw text spans and slot lineage for every print again.
  function readArchive(printId: number) {
    const archive = r.archiveById.get(printId);
    if (!archive) throw Error("Unknown source print: " + printId);
    return archive;
  }
  return deepFreeze({
    receipt,
    receiptSha256,
    manifest,
    printIds: snapshot.records.map((v) => v.printId),
    decisions: r.decisions,
    issues: r.issues,
    reverseDependencies: r.reverseDependencies,
    verification: r.verification,
    dictionaryDigest: r.dictionaryDigest,
    catalog: r.catalog,
    readArchive,
    readPrint(printId: number) {
      const archive = readArchive(printId);
      const record = snapshot.recordById.get(printId);
      if (!record) throw Error("Unknown source print: " + printId);
      return deepFreeze({
        raw: record.row,
        archive,
        lineage: buildLineage(record, archive, r.matrix09Check?.slotMembers),
      });
    },
  });
}

export type ConfirmedSource = ReturnType<typeof readConfirmedSource>;
