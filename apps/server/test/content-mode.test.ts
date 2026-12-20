import { expect, test } from "vitest";
import { createDatabase } from "@open-poke-dojo/database";
import { approvedContent } from "../src/content/index.js";
import { createDojoServer } from "../src/app.js";

test("CP50 missing approval fails before even opening application storage", async () => {
  for (const contentMode of ["formal", undefined] as const) {
    const server = createDojoServer({
      ...(contentMode ? { contentMode } : {}),
      get db(): never {
        throw Error("storage accessed");
      },
    });
    await expect(server).rejects.toThrow("NO_APPROVED_CONTENT");
  }
});

test("CP50 the scoped content reader fails closed without an active version", async () => {
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const registryId = "bbde7edf-ed83-4403-a39d-c4a567902678";
    const reader = approvedContent(db, { registryId, realm: "production" });
    const scope = {
      region: "CN",
      language: "zh-CN",
      mode: "solo_mirror",
      format: "standard",
    } as const;
    expect(await reader.resolveForNewMatch(scope)).toEqual({
      status: "unavailable",
      code: "NO_APPROVED_CONTENT",
    });
    expect(
      await reader.readHistoricalVersion({
        ...scope,
        registryId,
        realm: "production",
        activationId: "old",
        epoch: 1,
        decisionDigest: "a".repeat(64),
        executionDigest: "b".repeat(64),
        candidateDigest: "c".repeat(64),
      }),
    ).toEqual({ status: "unavailable", code: "HISTORY_UNAVAILABLE" });
  } finally {
    await db.close();
  }
});
