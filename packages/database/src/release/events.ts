import { eq, sql } from "drizzle-orm";
import type { DojoDatabase } from "../client.js";
import { authorizeRelease, type ReleaseAccess, type ReleaseTx } from "./authority.js";
import { contentReleaseEvents, type ReleaseReceipt } from "./tables.js";

export type Store = DojoDatabase["db"] | ReleaseTx;
export type Operation = ReleaseAccess & { principal: string };
export type Outcome = Pick<
  ReleaseReceipt,
  "candidateDigest" | "evidenceDigest" | "decisionDigest" | "changes" | "recordedAt"
>;

export async function databaseTime(tx: ReleaseTx) {
  const { rows } = await tx.execute(sql`select
    to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as instant`);
  return String(rows[0]!.instant);
}

export async function previousResult(db: Store, op: Operation) {
  const [old] = await db
    .select()
    .from(contentReleaseEvents)
    .where(eq(contentReleaseEvents.operationId, op.operationId));
  if (!old) return;
  if (
    old.requestDigest !== op.requestDigest ||
    old.request !== op.request ||
    old.signature !== op.signature ||
    old.principal !== op.principal
  )
    throw Error("OPERATION_CONFLICT");
  return old.result;
}

// The caller may have spent time checking the offline archive. Serialize only
// the write, check the receipt again and sample the database clock under lock.
export async function recordOperation(
  database: DojoDatabase,
  original: Operation,
  perform: (tx: ReleaseTx, op: Operation) => Promise<Outcome>,
) {
  const op = structuredClone(original);
  return database.db.transaction(async (tx) => {
    const {
      operationId,
      registryId,
      requestDigest,
      request,
      signature,
      reason,
      principal,
      keyId,
      realm,
    } = op;
    const action = op.command.action;
    await tx.execute(sql`select pg_advisory_xact_lock(1768424200,hashtext(${operationId}))`);
    if ((await authorizeRelease(tx, op, true)) !== principal) throw Error("RELEASE_FORBIDDEN");
    const prior = await previousResult(tx, op);
    if (prior) return prior;
    const result: ReleaseReceipt = {
      schemaVersion: 1,
      realm,
      registryId,
      operationId,
      requestDigest,
      action,
      ...(await perform(tx, op)),
    };
    await tx.insert(contentReleaseEvents).values({
      operationId,
      registryId,
      requestDigest,
      request,
      signature,
      reason,
      principal,
      keyId,
      action,
      recordedAt: result.recordedAt,
      result,
    });
    return result;
  });
}
