import { createHash, createPublicKey, verify } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ReleaseScope, Pointer } from "./tables.js";
import { sql } from "drizzle-orm";
import type { Format, MatchMode } from "@open-poke-dojo/protocol";
import type { DojoDatabase } from "../client.js";

export type ReleaseTx = Parameters<Parameters<DojoDatabase["db"]["transaction"]>[0]>[0];
export type Realm = "rehearsal" | "production";
export interface Registry {
  realm: Realm;
  registryId: string;
}
export interface Channel {
  region: "CN";
  language: "zh-CN";
  format: Format;
  mode: MatchMode;
}
export type ReleaseAction = "register" | "approve" | "reject" | "activate" | "stop" | "revoke";
export interface ReleaseAccess extends Registry {
  keyId: string;
  operationId: string;
  reason: string;
  requestDigest: string;
  command:
    | {
        action: "register" | "approve" | "reject";
        candidateDigest: string;
        evidenceDigest: string;
        scope: ReleaseScope;
        predecessorDecision?: string | null;
      }
    | (Omit<Channel, "mode"> & {
        action: "activate" | "stop" | "revoke";
        decisionDigest: string;
        expected: Pick<Pointer, "mode" | "epoch" | "decisionDigest">[];
      });
  request: string;
  signature: string;
}

const capabilities = {
  register: "register",
  approve: "approve",
  reject: "approve",
  activate: "publish",
  stop: "publish",
  revoke: "revoke",
};

type ChannelRequest = Extract<ReleaseAccess["command"], { expected: unknown }>;
export function affectedDecisions({ decisionDigest, expected }: ChannelRequest) {
  return [
    ...new Set([
      decisionDigest,
      ...expected.flatMap((p) => (p.decisionDigest ? [p.decisionDigest] : [])),
    ]),
  ].sort();
}

function authorizedChannels(command: ReleaseAccess["command"]) {
  const { action } = command;
  if (!Object.hasOwn(capabilities, action)) throw Error("RELEASE_FORBIDDEN");
  const material = action === "register" || action === "approve" || action === "reject";
  if (material !== "scope" in command || material === "expected" in command)
    throw Error("RELEASE_FORBIDDEN");
  if ("expected" in command) {
    for (const item of command.expected) {
      const { mode, epoch, decisionDigest } = item;
      if (!isDeepStrictEqual(item, { mode, epoch, decisionDigest }))
        throw Error("RELEASE_FORBIDDEN");
    }
  }
  const { region, language, format } = "scope" in command ? command.scope : command;
  const modes = "scope" in command ? command.scope.modes : command.expected.map((c) => c.mode);
  if (!modes.length || modes.some((m, i) => i > 0 && m <= modes[i - 1]!))
    throw Error("RELEASE_FORBIDDEN");
  return modes.map((mode) => ({ region, language, format, mode }));
}

// The registry and public keys belong to the database owner. The adapter has
// no path to populate them from a candidate, an operator name or an HTTP call.
export async function authorizeRelease(
  db: DojoDatabase["db"] | ReleaseTx,
  access: ReleaseAccess,
  lock = false,
) {
  const { realm, registryId, keyId, operationId, reason, command } = access;
  const { action } = command;
  const channels = authorizedChannels(command);
  if (
    !isDeepStrictEqual(JSON.parse(access.request), {
      schemaVersion: "opd.release.v1",
      realm,
      registryId,
      keyId,
      operationId,
      reason,
      command,
    }) ||
    createHash("sha256").update(access.request).digest("hex") !== access.requestDigest
  )
    throw Error("RELEASE_FORBIDDEN");
  const grants = lock
    ? sql`opd_lock_release_grants(${keyId},${capabilities[action]})`
    : sql`content_grants`;
  const { rows } = await db.execute(sql`
    select o.principal, o.public_key, g.region, g.language, g.format, g.mode
    from content_registry r cross join content_operators o
    join ${grants} g on o.key_id=g.key_id
    where r.registry_id=${registryId} and r.realm=${realm} and o.key_id=${keyId}
      and g.capability=${capabilities[action]}
  `);
  const identity = rows[0];
  if (
    !identity ||
    channels.some(
      (c) =>
        !rows.some(
          (g) =>
            g.region === c.region &&
            g.language === c.language &&
            g.format === c.format &&
            g.mode === c.mode,
        ),
    )
  )
    throw Error("RELEASE_FORBIDDEN");
  const key = createPublicKey(String(identity.public_key));
  if (
    key.asymmetricKeyType !== "ed25519" ||
    !verify(null, Buffer.from(access.request), key, Buffer.from(access.signature, "hex"))
  )
    throw Error("RELEASE_FORBIDDEN");
  return String(identity.principal);
}
