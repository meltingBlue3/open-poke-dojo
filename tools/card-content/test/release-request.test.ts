import { createDatabase, sql } from "@open-poke-dojo/database";
import { canonicalBytes, readContentJson } from "@open-poke-dojo/cards";
import { expect, test } from "vitest";
import { operator, provision, target } from "./release-credentials.js";
import { authenticateRequest } from "../src/release/request.js";

const activate = {
  action: "activate",
  region: "CN",
  language: "zh-CN",
  format: "standard",
  decisionDigest: "a".repeat(64),
  expected: [{ mode: "solo_mirror", epoch: 0, decisionDigest: null }],
};

test("CP50 a signed request grants nothing outside its registry, role and exact channels", async () => {
  const database = await createDatabase();
  try {
    await database.ensureSchema();
    const publisher = operator("publisher");
    const signed = publisher.sign(activate);
    const verify = (bytes: Uint8Array) => authenticateRequest(database, "rehearsal", bytes);
    await expect(verify(signed)).rejects.toThrow("RELEASE_FORBIDDEN");
    await provision(database);
    await publisher.grant(database, "publish");
    await expect(verify(signed)).resolves.toMatchObject({
      principal: publisher.principal,
      ...target,
    });
    await expect(authenticateRequest(database, "production", signed)).rejects.toThrow(
      "RELEASE_FORBIDDEN",
    );
    const altered = readContentJson(signed) as { request: { reason: string } };
    altered.request.reason = "forged";
    const another = operator(publisher.keyId);
    const wrongRegistry = "00000000-0000-4000-8000-000000000001";
    for (const attack of [
      canonicalBytes(altered),
      another.sign(activate),
      publisher.sign(activate, "prod", { realm: "production" }),
      publisher.sign(activate, "other", { registryId: wrongRegistry }),
      publisher.sign({ ...activate, action: "revoke" }),
      publisher.sign({ ...activate, format: "expanded" }),
      publisher.sign({
        ...activate,
        expected: [{ mode: "friend_room", epoch: 0, decisionDigest: null }, ...activate.expected],
      }),
    ])
      await expect(verify(attack)).rejects.toThrow("RELEASE_FORBIDDEN");
    expect(() =>
      publisher.sign({ ...activate, expected: [...activate.expected, ...activate.expected] }),
    ).toThrow();
    expect(() => publisher.sign(activate, "unknown", { approved: true })).toThrow();
    await database.db.execute(sql`delete from content_grants`);
    await expect(verify(signed)).rejects.toThrow("RELEASE_FORBIDDEN");
  } finally {
    await database.close();
  }
});
