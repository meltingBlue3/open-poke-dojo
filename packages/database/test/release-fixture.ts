import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import {
  sql,
  releaseRepository,
  type DojoDatabase,
  type ReleaseAccess,
  type ReleaseScope,
  type RegisteredMaterial,
} from "../src/index.js";

export const solo = {
  region: "CN",
  language: "zh-CN",
  format: "standard",
  mode: "solo_mirror",
} as const;
export const friend = { ...solo, mode: "friend_room" } as const;
export const selected = (
  epoch: number,
  decisionDigest: string | null = null,
  mode: ReleaseScope["modes"][number] = "solo_mirror",
) => ({ mode, epoch, decisionDigest });
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

// Exercise storage and locking independently of the card verifier. These opaque
// strings are not valid content documents and cannot pass the offline adapter.
export async function storageFixture(database: DojoDatabase) {
  const repo = releaseRepository(database);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const registryId = randomUUID(),
    keyId = "storage-test",
    principal = "isolated";
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  await database.db.execute(
    sql`insert into content_registry(registry_id,realm) values(${registryId},'rehearsal')`,
  );
  await database.db.execute(
    sql`insert into content_operators values(${keyId},${principal},${pem})`,
  );
  await database.db.execute(sql`insert into content_grants
    select ${keyId}, a, region,language,format,mode from content_channels
    cross join unnest(array['register','approve','publish','revoke']) a`);
  const command = (body: ReleaseAccess["command"], operationId = randomUUID() as string) => {
    const data = {
      schemaVersion: "opd.release.v1",
      registryId,
      realm: "rehearsal" as const,
      keyId,
      operationId,
      reason: "test",
      command: body,
    };
    const request = JSON.stringify(data);
    return {
      ...data,
      request,
      principal,
      signature: sign(null, Buffer.from(request), privateKey).toString("hex"),
      requestDigest: hash(request),
    };
  };
  const operation = (
    action: "activate" | "stop" | "revoke",
    decisionDigest: string,
    expected: ReturnType<typeof selected>[],
    id?: string,
  ) =>
    command(
      { action, decisionDigest, expected, region: "CN", language: "zh-CN", format: "standard" },
      id,
    );
  const release = async (name: string, overrides: Partial<ReleaseScope> = {}) => {
    const scope: ReleaseScope = {
      region: "CN",
      language: "zh-CN",
      format: "standard",
      modes: ["solo_mirror"],
      effectiveFrom: "2000-01-01T00:00:00.000Z",
      effectiveUntil: null,
      ...overrides,
    };
    const candidateDigest = hash("candidate" + name),
      evidenceDigest = hash("evidence" + name);
    const material: RegisteredMaterial = {
      candidateDigest,
      evidenceDigest,
      series: name,
      revision: "1",
      predecessorDigest: null,
      predecessorRevision: null,
      scope,
      sourceBatchId: "simulated",
      ledgerDigest: hash("ledger"),
      executionDigest: hash("execution"),
      planDigest: hash("plan"),
      descriptor: "descriptor" + name,
      execution: "execution",
      plan: "plan",
      evidence: "evidence" + name,
      archiveDigest: hash("archive"),
    };
    const pin = { candidateDigest, evidenceDigest, scope };
    await repo.importRelease(command({ action: "register", ...pin }), material);
    const decision = "decision" + name,
      decisionDigest = hash(decision);
    await repo.decide(
      command({ action: "approve", ...pin, predecessorDecision: null }),
      material,
      () => ({ decision, decisionDigest }),
    );
    return { material, decision, decisionDigest };
  };
  return { command, operation, release, repo, registryId };
}
