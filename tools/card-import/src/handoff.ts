import { mkdirSync } from "node:fs";
import { cleanSinglePrint } from "./cleaning.js";
import { applyDecisionsToPrint } from "./decisions.js";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  artifactDirectory,
  readConfirmedMaterials,
  stageArtifacts,
  verifyMaterials,
} from "./artifacts.js";
import { assertIssued, digest } from "./proof.js";
import { sameCoverage } from "./scope.js";
import type { PipelineResult, SourceScopeDeclaration } from "./types.js";

interface ChangeList {
  readonly addedPrintIds: readonly number[];
  readonly withdrawnPrintIds: readonly number[];
  readonly changedPrintIds: readonly number[];
}
interface Review {
  readonly reviewer: string;
  readonly reason: string;
  readonly targetDigest: string;
}
interface Request {
  readonly handoffId: string;
  readonly expectedPredecessorBatchId: string | null;
  readonly confirmedAt: string;
}

export interface HandoffRecord {
  readonly handoffId: string;
  readonly batchId: string;
  readonly predecessorBatchId: string | null;
  readonly materialBatchId: string;
  readonly manifestSha256: string;
  readonly sourceSnapshotId: string;
  readonly scope: SourceScopeDeclaration;
  readonly kind: "normal" | "rollback";
  readonly confirmedAt: string;
  readonly reviewer: string;
  readonly reason: string;
  readonly restoredBatchId?: string;
  readonly changes: ChangeList;
}

export interface HandoffAttemptResult {
  readonly status:
    | "confirmed"
    | "idempotent_replay"
    | "rejected_stale_predecessor"
    | "rejected_validation_only"
    | "rejected_incomplete_gates"
    | "rejected_request_conflict";
  readonly record?: HandoffRecord;
  readonly reason: string;
}
type ReadHandle = HandoffRecord &
  Pick<PipelineResult, "manifest" | "archives" | "reverseDependencies">;
type Connection = DatabaseSync;

const invalid = (reason: string): HandoffAttemptResult => ({
  status: "rejected_incomplete_gates",
  reason,
});
const stale = (): HandoffAttemptResult => ({
  status: "rejected_stale_predecessor",
  reason: "Plan, request and current predecessor must match",
});
const conflict = (): HandoffAttemptResult => ({
  status: "rejected_request_conflict",
  reason: "A handoff or batch id is already bound to a different request",
});
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
function receipt(row: Record<string, unknown> | undefined): HandoffRecord | null {
  return row ? (JSON.parse(String(row["receipt"])) as HandoffRecord) : null;
}
function head(db: Connection): HandoffRecord | null {
  return receipt(db.prepare("SELECT receipt FROM handoffs ORDER BY seq DESC LIMIT 1").get());
}
function lookup(db: Connection, id: string): HandoffRecord | null {
  return receipt(db.prepare("SELECT receipt FROM handoffs WHERE batch_id=?").get(id));
}

// The writer and read-only spec 12 adapter must agree on the evidence
// derivable from the verified batch, not merely trust strings in a receipt.
export function normalEvidence(r: PipelineResult) {
  const { scope } = r.snapshot;
  const delta = r.verification.changeSet;
  const changes: ChangeList = {
    addedPrintIds: delta
      ? [...delta.addedPrintIds, ...delta.reappearedPrintIds]
      : r.archives.map((a) => a.printId),
    withdrawnPrintIds: delta?.withdrawnPrintIds ?? [],
    changedPrintIds: delta?.continuingChangedPrintIds ?? [],
  };
  return {
    changes,
    reviewer: scope.attestation?.reviewedBy ?? "spec-13-frozen-baseline",
    reason: scope.attestation?.sourceRevision ?? "verified reference snapshot and 09",
  };
}

// A review receipt cannot reinstate an expired, withdrawn or superseded
// correction. Re-evaluate the original positions under the current decisions.
function checkRollbackDecisions(current: PipelineResult, target: PipelineResult) {
  const ids = new Set(current.decisions.flatMap((d) => d.scope.printIds));
  for (const rec of target.snapshot.records) {
    const old = target.archiveById.get(rec.printId)!;
    if (!old.decisionApplications.length && !ids.has(rec.printId)) continue;
    const checked = applyDecisionsToPrint(
      rec,
      cleanSinglePrint(rec),
      current.decisions,
      current.snapshot.scope,
    );
    if (digest(old) !== digest(checked))
      throw new Error("Rollback requires re-review of decisions for print " + rec.printId);
  }
}

export function rollbackEvidence(current: PipelineResult, target: PipelineResult): ChangeList {
  checkRollbackDecisions(current, target);
  const changedPrintIds: number[] = [],
    addedPrintIds: number[] = [],
    withdrawnPrintIds: number[] = [];
  for (const a of target.archives) {
    const prev = current.archiveById.get(a.printId);
    if (!prev) addedPrintIds.push(a.printId);
    else if (
      digest(prev) !== digest(a) ||
      digest(current.snapshot.recordById.get(a.printId)!.row) !==
        digest(target.snapshot.recordById.get(a.printId)!.row)
    )
      changedPrintIds.push(a.printId);
  }
  for (const a of current.archives)
    if (!target.archiveById.has(a.printId)) withdrawnPrintIds.push(a.printId);
  return { addedPrintIds, withdrawnPrintIds, changedPrintIds };
}

/**
 * A local, single-coverage handoff log. Files are staged outside the lock.
 * A committed row is both the version pointer and a pending notification.
 * No reader enumerates a directory to decide which version is authoritative.
 */
export class AtomicHandoffStore {
  private readonly base: string;
  constructor(base: string) {
    this.base = path.resolve(base);
    mkdirSync(this.base, { recursive: true });
    this.connect((db) =>
      db.exec(`
     CREATE TABLE IF NOT EXISTS handoffs(
       seq INTEGER PRIMARY KEY, handoff_id TEXT NOT NULL UNIQUE, batch_id TEXT NOT NULL UNIQUE,
       request_digest TEXT NOT NULL, receipt TEXT NOT NULL,
       delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered IN (0,1))
     ) STRICT;
     CREATE TABLE IF NOT EXISTS bindings(
       match_id TEXT PRIMARY KEY,batch_id TEXT NOT NULL REFERENCES handoffs(batch_id)
     ) STRICT;`),
    );
  }

  private connect<T>(fn: (db: Connection) => T, write = false): T {
    const db = new DatabaseSync(path.join(this.base, "handoffs.sqlite3"));
    try {
      db.exec("PRAGMA busy_timeout=15000; PRAGMA synchronous=FULL;");
      if (write) db.exec("BEGIN IMMEDIATE");
      const value = fn(db);
      if (write) db.exec("COMMIT");
      return value;
    } finally {
      // Closing rolls back any incomplete transaction, including a failed commit.
      db.close();
    }
  }

  getCurrentBatchId(): string | null {
    return this.connect((db) => head(db)?.batchId ?? null);
  }
  getStatus() {
    return this.connect((db) => {
      const rows = db.prepare("SELECT receipt,delivered FROM handoffs ORDER BY seq").all();
      const history = rows.map((row) => receipt(row)!);
      return {
        currentBatchId: history.at(-1)?.batchId ?? null,
        history,
        pending: history.filter((_, i) => rows[i]!["delivered"] === 0),
      };
    });
  }
  getHistory(): readonly HandoffRecord[] {
    return this.getStatus().history;
  }
  getPending(): readonly HandoffRecord[] {
    return this.getStatus().pending;
  }
  markDelivered(handoffId: string): boolean {
    return this.connect(
      (db) =>
        db.prepare("UPDATE handoffs SET delivered=1 WHERE handoff_id=?").run(handoffId).changes ===
        1,
      true,
    );
  }

  private read(record: HandoffRecord): PipelineResult {
    return readConfirmedMaterials(
      this.base,
      record.materialBatchId,
      record.manifestSha256,
      record.batchId,
    );
  }
  private find(batchId?: string): HandoffRecord | null {
    return this.connect((db) => (batchId === undefined ? head(db) : lookup(db, batchId)));
  }
  loadBatch(batchId?: string): PipelineResult {
    const record = this.find(batchId);
    if (!record) throw new Error("No confirmed batch for the requested predecessor");
    return this.read(record);
  }
  openReadHandle(batchId?: string): ReadHandle | null {
    const record = this.find(batchId);
    if (!record) return null;
    const { manifest, archives, reverseDependencies } = this.read(record);
    return { ...record, manifest, archives, reverseDependencies };
  }

  // A durable test binding for revision isolation. Runtime games lock packages under spec 12.
  lockMatchToCurrentBatch(matchId: string): string {
    if (!matchId.trim()) throw new Error("Missing match id");
    return this.connect((db) => {
      const current = head(db);
      if (!current) throw new Error("No confirmed batch available");
      db.prepare("INSERT OR IGNORE INTO bindings(match_id,batch_id) VALUES(?,?)").run(
        matchId,
        current.batchId,
      );
      return String(
        db.prepare("SELECT batch_id FROM bindings WHERE match_id=?").get(matchId)!["batch_id"],
      );
    }, true);
  }
  getMatchLockedBatch(matchId: string): ReadHandle | null {
    const binding = this.connect((db) =>
      db.prepare("SELECT batch_id FROM bindings WHERE match_id=?").get(matchId),
    );
    return binding ? this.openReadHandle(String(binding["batch_id"])) : null;
  }

  private verify(record: HandoffRecord) {
    const { manifest } = verifyMaterials(
      artifactDirectory(this.base, record.materialBatchId),
      record.manifestSha256,
    );
    if (
      manifest.batchId !== record.materialBatchId ||
      manifest.purpose !== "formal" ||
      manifest.verdicts.batchIntegrity !== "valid" ||
      manifest.sourceSnapshotId !== record.sourceSnapshotId
    )
      throw new Error("Receipt and material do not agree");
  }
  private commit(
    request: Request,
    requestDigest: string,
    build: (db: Connection, prior: HandoffRecord | null) => HandoffRecord,
  ): HandoffAttemptResult {
    if (
      !request.handoffId.trim() ||
      !z.string().datetime({ offset: true }).safeParse(request.confirmedAt).success
    )
      return invalid("Missing handoff id or invalid confirmation time");
    return this.connect((db) => {
      const existing = db
        .prepare("SELECT receipt,request_digest FROM handoffs WHERE handoff_id=?")
        .get(request.handoffId);
      if (existing) {
        if (existing["request_digest"] !== requestDigest) return conflict();
        const record = receipt(existing)!;
        try {
          this.verify(record);
        } catch (e) {
          return invalid(message(e));
        }
        return { status: "idempotent_replay", record, reason: "Returning original receipt" };
      }
      const prior = head(db);
      if ((prior?.batchId ?? null) !== request.expectedPredecessorBatchId) return stale();
      let record: HandoffRecord;
      try {
        record = build(db, prior);
        if (prior && !sameCoverage(prior.scope, record.scope)) return invalid("Different coverage");
        if (lookup(db, record.batchId)) return conflict();
        this.verify(record);
      } catch (e) {
        return invalid(message(e));
      }
      db.prepare(
        "INSERT INTO handoffs(handoff_id,batch_id,request_digest,receipt) VALUES (?,?,?,?)",
      ).run(request.handoffId, record.batchId, requestDigest, JSON.stringify(record));
      return { status: "confirmed", record, reason: "Committed receipt and pending notification" };
    }, true);
  }

  confirmHandoff(request: Request & { readonly result: PipelineResult }): HandoffAttemptResult {
    const { result: r, expectedPredecessorBatchId: parent, handoffId, confirmedAt } = request;
    if (r.purpose !== "formal" || r.manifest.purpose !== "formal")
      return {
        status: "rejected_validation_only",
        reason: "Validation materials cannot be confirmed",
      };
    if (!r.canHandoff || r.identities.confirmedBatchId !== null || r.batchIntegrity !== "valid")
      return invalid("Unverified candidate");
    if (r.manifest.predecessorBatchId !== parent) return stale();
    const { batchId, sourceSnapshotId } = r.manifest;
    const { scope } = r.snapshot;
    // Lost acknowledgements must not require write access to the material directory
    // or recreate a disappeared batch. The transaction repeats this check for races.
    const existing = this.connect((db) =>
      receipt(db.prepare("SELECT receipt FROM handoffs WHERE handoff_id=?").get(handoffId)),
    );
    if (existing) {
      try {
        assertIssued(r);
        if (
          existing.kind !== "normal" ||
          existing.batchId !== batchId ||
          existing.predecessorBatchId !== parent
        )
          return conflict();
        this.verify(existing);
        return {
          status: "idempotent_replay",
          record: existing,
          reason: "Returning original receipt",
        };
      } catch (e) {
        return invalid(message(e));
      }
    }
    let manifestSha256: string;
    try {
      ({ manifestSha256 } = stageArtifacts(r, this.base));
    } catch (e) {
      return invalid(message(e));
    }
    const key = digest(["normal", batchId, parent, manifestSha256]);
    return this.commit(request, key, (_db, prior) => {
      if (prior) {
        if (
          r.verification.strategy !== "incremental" ||
          r.verification.predecessorManifestSha256 !== prior.manifestSha256
        )
          throw new Error("Missing verified predecessor evidence");
        this.verify(prior);
      }
      return {
        handoffId,
        batchId,
        materialBatchId: batchId,
        predecessorBatchId: parent,
        manifestSha256,
        sourceSnapshotId,
        scope,
        kind: "normal",
        confirmedAt,
        ...normalEvidence(r),
      };
    });
  }

  rollbackToBatch(
    request: Request & { readonly targetBatchId: string; readonly review: Review },
  ): HandoffAttemptResult {
    const {
      handoffId,
      confirmedAt,
      expectedPredecessorBatchId: parent,
      targetBatchId,
      review,
    } = request;
    if (!review?.reason.trim() || !review.reviewer.trim() || !review.targetDigest)
      return invalid("Missing rollback review");
    const key = digest([
      "rollback",
      parent,
      targetBatchId,
      review.targetDigest,
      review.reason,
      review.reviewer,
    ]);
    return this.commit(request, key, (db, prior) => {
      const target = lookup(db, targetBatchId);
      if (
        !prior ||
        !target ||
        target.batchId === prior.batchId ||
        target.manifestSha256 !== review.targetDigest
      )
        throw new Error("Rollback target missing, unchanged or unverified");
      const current = this.read(prior);
      const restored = this.read(target);
      const changes = rollbackEvidence(current, restored);
      return {
        kind: "rollback",
        handoffId,
        batchId: "rollback-" + key.slice(0, 40),
        predecessorBatchId: parent,
        restoredBatchId: targetBatchId,
        materialBatchId: target.materialBatchId,
        manifestSha256: target.manifestSha256,
        sourceSnapshotId: target.sourceSnapshotId,
        scope: target.scope,
        confirmedAt,
        reviewer: review.reviewer,
        reason: review.reason,
        changes,
      };
    });
  }
}
