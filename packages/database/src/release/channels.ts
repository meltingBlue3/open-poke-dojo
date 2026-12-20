import { isDeepStrictEqual as equal } from "node:util";
import { eq } from "drizzle-orm";
import type { DojoDatabase } from "../client.js";
import { affectedDecisions, type ReleaseTx, type Channel } from "./authority.js";
import { databaseTime, recordOperation, type Operation } from "./events.js";
import { byChannel, findDecision, findMaterial } from "./records.js";
import {
  contentChannels as channels,
  contentAuthorizations as authorizations,
  contentNotifications,
  type RegisteredMaterial,
  type Change,
  type Pointer,
  type ReleaseScope,
} from "./tables.js";

export interface InspectedRelease {
  decisionDigest: string;
  decision: string;
  material: RegisteredMaterial;
}

export function within(scope: ReleaseScope, c: Channel) {
  return (
    c.region === scope.region &&
    c.language === scope.language &&
    c.format === scope.format &&
    scope.modes.includes(c.mode)
  );
}
type Window = Pick<ReleaseScope, "effectiveFrom" | "effectiveUntil">;
export function canActivate(scope: Window, decidedAt: string, at: string) {
  return decidedAt <= at && effective(scope, at);
}
export function effective(scope: Window, at: string) {
  return scope.effectiveFrom <= at && (scope.effectiveUntil === null || at < scope.effectiveUntil);
}

async function checkArchive(tx: ReleaseTx, prepared: InspectedRelease[], id: string) {
  const pinned = prepared.find((c) => c.decisionDigest === id);
  const row = await findDecision(tx, id);
  if (
    !pinned ||
    !row ||
    row.decision !== pinned.decision ||
    !equal(await findMaterial(tx, row.candidateDigest, row.evidenceDigest), pinned.material)
  )
    throw Error("MATERIAL_MISMATCH");
}

// All writers take the complete, sorted authorization set before any channel.
// A changed predecessor is a failed compare-and-swap, never an extra late lock.
export function switchRelease(
  database: DojoDatabase,
  original: Operation,
  verified: InspectedRelease[],
) {
  const prepared = structuredClone(verified);
  return recordOperation(database, original, async (tx, { command, operationId }) => {
    if (!("expected" in command)) throw Error("INVALID_OPERATION");
    const { region, language, format, action, decisionDigest, expected } = command;
    const modes = expected.map((c) => c.mode);
    const ids = affectedDecisions(command);
    for (const id of ids) {
      const [grant] = await tx
        .select()
        .from(authorizations)
        .where(eq(authorizations.decisionDigest, id))
        .for("update");
      if (!grant) throw Error("NO_APPROVAL");
      if (id === decisionDigest && !grant.authorized) throw Error("APPROVAL_REVOKED");
    }
    const target = await findDecision(tx, decisionDigest);
    if (!target?.authorized || target.action !== "approve") throw Error("NO_APPROVAL");
    const { candidateDigest, evidenceDigest } = target;
    const approved = await findMaterial(tx, candidateDigest, evidenceDigest);
    if (!approved) throw Error("MATERIAL_MISSING");
    const { scope } = approved;
    if (action === "revoke" && !equal(scope.modes, modes)) throw Error("SCOPE_MISMATCH");
    const changes: Change[] = [];
    for (const item of expected) {
      const before: Pointer = {
        region,
        language,
        format,
        mode: item.mode,
        epoch: item.epoch,
        decisionDigest: item.decisionDigest,
      };
      if (!within(scope, before)) throw Error("SCOPE_MISMATCH");
      const [current] = await tx.select().from(channels).where(byChannel(before)).for("update");
      if (
        !current ||
        item.epoch !== current.epoch ||
        item.decisionDigest !== current.decisionDigest
      )
        throw Error("CHANNEL_STALE");
      if (action === "stop" && current.decisionDigest !== decisionDigest) throw Error("NOT_ACTIVE");
      if (action === "revoke" && current.decisionDigest !== decisionDigest) continue;
      changes.push({
        before,
        after: {
          ...before,
          epoch: before.epoch + 1,
          decisionDigest: action === "activate" ? decisionDigest : null,
        },
      });
    }
    if (action === "activate") for (const id of ids) await checkArchive(tx, prepared, id);
    const recordedAt = await databaseTime(tx);
    if (action === "activate" && !canActivate(scope, target.decidedAt, recordedAt))
      throw Error("OUTSIDE_EFFECTIVE_INTERVAL");
    if (action === "revoke") {
      await tx
        .update(authorizations)
        .set({ authorized: false, generation: 2, lastEvent: operationId })
        .where(eq(authorizations.decisionDigest, decisionDigest));
    }
    for (const { after } of changes) {
      await tx
        .update(channels)
        .set({ epoch: after.epoch, decisionDigest: after.decisionDigest, lastEvent: operationId })
        .where(byChannel(after));
    }
    await tx.insert(contentNotifications).values({ operationId, recipient: "content-cache" });
    return { candidateDigest, evidenceDigest, decisionDigest, recordedAt, changes };
  });
}
