import { isDeepStrictEqual as equal } from "node:util";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { DojoDatabase } from "../client.js";
import type { Channel } from "./authority.js";
import {
  contentCandidates as candidates,
  contentEvidence as evidence,
  contentChannels as channels,
  contentDecisions as decisions,
  contentAuthorizations as authorizations,
  contentNotifications as notices,
  type RegisteredMaterial,
} from "./tables.js";
import { findDecision, findMaterial, byChannel } from "./records.js";
import { switchRelease, type InspectedRelease } from "./channels.js";
import { databaseTime, previousResult, recordOperation, type Operation } from "./events.js";

function importRelease(database: DojoDatabase, original: Operation, data: RegisteredMaterial) {
  const material = structuredClone(data);
  return recordOperation(database, original, async (tx, { command }) => {
    const { evidenceDigest, evidence: report, archiveDigest, ...candidate } = material;
    const { candidateDigest, planDigest, series, predecessorDigest, predecessorRevision } =
      candidate;
    if (
      command.action !== "register" ||
      candidateDigest !== command.candidateDigest ||
      evidenceDigest !== command.evidenceDigest ||
      !equal(candidate.scope, command.scope)
    )
      throw Error("MATERIAL_MISMATCH");
    if (predecessorDigest) {
      const [parent] = await tx
        .select({ series: candidates.series, revision: candidates.revision })
        .from(candidates)
        .where(eq(candidates.candidateDigest, predecessorDigest));
      if (parent?.series !== series || parent.revision !== predecessorRevision)
        throw Error("CANDIDATE_PREDECESSOR");
    }
    await tx.insert(candidates).values(candidate).onConflictDoNothing();
    const [saved] = await tx
      .select()
      .from(candidates)
      .where(eq(candidates.candidateDigest, candidateDigest));
    if (!equal(candidate, saved)) throw Error("REVISION_CONFLICT");
    await tx
      .insert(evidence)
      .values({ candidateDigest, planDigest, evidenceDigest, evidence: report, archiveDigest })
      .onConflictDoNothing();
    if (!equal(await findMaterial(tx, candidateDigest, evidenceDigest), material))
      throw Error("EVIDENCE_CONFLICT");
    return {
      candidateDigest,
      evidenceDigest,
      decisionDigest: null,
      changes: [],
      recordedAt: await databaseTime(tx),
    };
  });
}

type IssueDecision = (
  authority: string,
  decidedAt: string,
) => { decisionDigest: string; decision: string };

function decide(
  database: DojoDatabase,
  original: Operation,
  verified: RegisteredMaterial,
  issue: IssueDecision,
) {
  const material = structuredClone(verified);
  return recordOperation(database, original, async (tx, op) => {
    const { command, operationId } = op;
    if (command.action !== "approve" && command.action !== "reject")
      throw Error("INVALID_OPERATION");
    const { action, candidateDigest, evidenceDigest, predecessorDecision } = command;
    if (
      !equal(command.scope, material.scope) ||
      !equal(await findMaterial(tx, candidateDigest, evidenceDigest), material)
    )
      throw Error("MATERIAL_MISMATCH");
    if (predecessorDecision) {
      const previous = await findDecision(tx, predecessorDecision);
      if (
        !previous ||
        (previous.candidateDigest !== candidateDigest &&
          previous.candidateDigest !== material.predecessorDigest)
      )
        throw Error("DECISION_PREDECESSOR");
    }
    const authority = [op.realm, op.registryId, op.keyId, op.principal].join("/");
    const recordedAt = await databaseTime(tx);
    const { decision, decisionDigest } = issue(authority, recordedAt);
    await tx.insert(decisions).values({
      action,
      candidateDigest,
      evidenceDigest,
      operationId,
      predecessorDecision: predecessorDecision ?? null,
      authority,
      decidedAt: recordedAt,
      decision,
      decisionDigest,
    });
    if (action === "approve")
      await tx.insert(authorizations).values({ decisionDigest, lastEvent: operationId });
    return { candidateDigest, evidenceDigest, decisionDigest, recordedAt, changes: [] };
  });
}

export function releaseRepository(database: DojoDatabase) {
  const { db } = database;
  return {
    receipt: (op: Operation) => previousResult(db, op),
    importRelease: (op: Operation, material: RegisteredMaterial) =>
      importRelease(database, op, material),
    material: (candidateDigest: string, evidenceDigest: string) =>
      findMaterial(db, candidateDigest, evidenceDigest),
    decision: (digest: string) => findDecision(db, digest),
    decide: (op: Operation, material: RegisteredMaterial, issue: IssueDecision) =>
      decide(database, op, material, issue),
    switchRelease: (op: Operation, prepared: InspectedRelease[]) =>
      switchRelease(database, op, prepared),
    pendingNotifications: () =>
      db
        .select({ operationId: notices.operationId, attempts: notices.attempts })
        .from(notices)
        .where(and(eq(notices.recipient, "content-cache"), isNull(notices.deliveredAt)))
        // A failed batch must not hide all later invalidations on every retry.
        .orderBy(sql`${notices.attemptedAt} asc nulls first`, asc(notices.operationId))
        .limit(100),
    async recordNotification(operationId: string, delivered: boolean) {
      await db
        .update(notices)
        .set({
          attempts: sql`${notices.attempts}+1`,
          attemptedAt: sql`clock_timestamp()`,
          deliveredAt: delivered ? sql`clock_timestamp()` : null,
        })
        .where(
          and(
            eq(notices.recipient, "content-cache"),
            eq(notices.operationId, operationId),
            isNull(notices.deliveredAt),
          ),
        );
    },
    async channel(c: Channel) {
      return (await db.select().from(channels).where(byChannel(c)))[0];
    },
  };
}
