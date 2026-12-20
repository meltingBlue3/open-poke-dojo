import { expect, test } from "vitest";
import { createDatabase, matchStartRequests, matches } from "@open-poke-dojo/database";
import { createRehearsalCoordinator } from "../src/content/coordinator.js";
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

test("CP50 the rehearsal host rejects production, caller-selected entropy and unapproved modes before reservation", async () => {
  const db = await createDatabase();
  const registryId = "bbde7edf-ed83-4403-a39d-c4a567902678";
  try {
    await db.ensureSchema();
    expect(() => createRehearsalCoordinator(db, { realm: "production", registryId })).toThrow(
      "REHEARSAL_REQUIRED",
    );
    const game = createRehearsalCoordinator(db, { realm: "rehearsal", registryId });
    const A = { userId: "host", deckId: "deck", revision: 1 };
    const B = { ...A, userId: "guest" };
    const options = { requestId: "first", format: "standard" as const, A, spectators: false };
    const solo = {
      ...options,
      B: A,
      mode: "solo_mirror" as const,
      roomCode: null,
      difficulty: null,
    };
    await expect(game.start("guest", solo)).rejects.toThrow("INVALID_START");
    const forged = { ...solo, seed: [1, 2, 3, 4] };
    await expect(game.start("host", forged)).rejects.toThrow("INVALID_START");
    for (const input of [
      solo,
      { ...solo, mode: "ai_practice", difficulty: "tactical" },
      { ...solo, mode: "friend_room", B, roomCode: "123-456" },
      { ...solo, mode: "online_matchmaking", B },
    ] as const)
      await expect(game.start("host", input)).rejects.toThrow("NO_APPROVED_CONTENT");
    expect(await db.db.select().from(matchStartRequests)).toEqual([]);
    expect(await db.db.select().from(matches)).toEqual([]);
    await game.close();
  } finally {
    await db.close();
  }
});
