import { generateKeyPairSync, randomUUID } from "node:crypto";
import { sql, type DojoDatabase } from "@open-poke-dojo/database";
import { canonicalBytes } from "@open-poke-dojo/cards";
import { signRelease } from "../src/release/request.js";

export const target = { registryId: randomUUID(), realm: "rehearsal" as const };
export const solo = {
  region: "CN",
  language: "zh-CN",
  format: "standard",
  mode: "solo_mirror",
} as const;
export function operator(keyId: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const privatePem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const publicPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const principal = "test-" + keyId;
  return {
    keyId,
    privatePem,
    publicPem,
    principal,
    async grant({ db }: DojoDatabase, capability: string, mode: string = "solo_mirror") {
      await db.execute(sql`insert into content_operators(key_id,principal,public_key)
        values(${keyId},${principal},${publicPem}) on conflict do nothing`);
      await db.execute(
        sql`insert into content_grants values(${keyId},${capability},'CN','zh-CN','standard',${mode})`,
      );
    },
    sign(command: unknown, operationId = randomUUID() as string, more: object = {}) {
      return signRelease(
        canonicalBytes({
          schemaVersion: "opd.release.v1",
          ...target,
          keyId,
          operationId,
          reason: "isolated review",
          command,
          ...more,
        }),
        privatePem,
      );
    },
  };
}
export async function provision({ db }: DojoDatabase) {
  await db.execute(
    sql`insert into content_registry(registry_id,realm) values(${target.registryId},${target.realm})`,
  );
}
