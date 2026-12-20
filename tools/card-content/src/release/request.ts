import { createPrivateKey, sign } from "node:crypto";
import { z } from "zod";
import { ScopeSchema, canonicalBytes, readContentJson } from "@open-poke-dojo/cards";
import { authorizeRelease, type DojoDatabase, type Realm } from "@open-poke-dojo/database";
import { sha256 } from "../hash.js";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const material = { candidateDigest: digest, evidenceDigest: digest, scope: ScopeSchema };
const decision = { ...material, predecessorDecision: digest.nullable() };
const selection = {
  region: z.literal("CN"),
  language: z.literal("zh-CN"),
  format: z.enum(["standard", "expanded"]),
  decisionDigest: digest,
  expected: z
    .array(
      z.strictObject({
        mode: z.enum(["ai_practice", "friend_room", "online_matchmaking", "solo_mirror"]),
        epoch: z.number().int().min(0).max(2147483647),
        decisionDigest: digest.nullable(),
      }),
    )
    .min(1)
    .max(4),
};

const requestSchema = z
  .strictObject({
    schemaVersion: z.literal("opd.release.v1"),
    realm: z.enum(["rehearsal", "production"]),
    registryId: z
      .string()
      .uuid()
      .refine((s) => s === s.toLowerCase()),
    operationId: id,
    keyId: id,
    reason: z
      .string()
      .min(1)
      .max(1024)
      .refine((v) => !!v.trim()),
    command: z.discriminatedUnion("action", [
      z.strictObject({ action: z.literal("register"), ...material }),
      z.strictObject({ action: z.literal("approve"), ...decision }),
      z.strictObject({ action: z.literal("reject"), ...decision }),
      z.strictObject({ action: z.literal("activate"), ...selection }),
      z.strictObject({ action: z.literal("stop"), ...selection }),
      z.strictObject({ action: z.literal("revoke"), ...selection }),
    ]),
  })
  .refine(({ command }) => {
    const modes = "scope" in command ? command.scope.modes : command.expected.map((c) => c.mode);
    return modes.every((m, i) => !i || modes[i - 1]! < m);
  }, "Expected distinct sorted modes");

const envelope = z.strictObject({
  request: requestSchema,
  signature: z.string().regex(/^[0-9a-f]{128}$/u),
});

function parseRequest<T>(decode: () => T): T {
  try {
    return decode();
  } catch {
    // Schema diagnostics can include private request fields.
    throw Error("INVALID_RELEASE_REQUEST");
  }
}

export function signRelease(input: Uint8Array, pem: string) {
  const request = parseRequest(() => requestSchema.parse(readContentJson(input, "authoring")));
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "ed25519") throw Error("RELEASE_KEY_TYPE");
  return canonicalBytes({
    request,
    signature: sign(null, canonicalBytes(request), key).toString("hex"),
  });
}

export function readSignedRequest(bytes: Uint8Array) {
  return parseRequest(() => envelope.parse(readContentJson(bytes)));
}

export async function authenticateRequest(database: DojoDatabase, realm: Realm, bytes: Uint8Array) {
  const { request, signature } = readSignedRequest(bytes);
  if (request.realm !== realm || (realm === "production" && database.driver !== "pg"))
    throw Error("RELEASE_FORBIDDEN");
  const { command, registryId, keyId, operationId, reason } = request;
  const body = canonicalBytes(request);
  const access = {
    realm,
    registryId,
    keyId,
    command,
    reason,
    operationId,
    requestDigest: sha256(body),
    request: Buffer.from(body).toString("utf8"),
    signature,
  };
  const principal = await authorizeRelease(database.db, access);
  return { ...access, principal };
}
export type AuthenticatedRequest = Awaited<ReturnType<typeof authenticateRequest>>;
