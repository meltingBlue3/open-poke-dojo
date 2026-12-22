import { expect, test } from "vitest";
import { createDatabase, decks, eq, matches } from "@open-poke-dojo/database";
import { createDojoServer } from "../src/app.js";
import { packageProvider, verificationProvider } from "../src/content.js";
import { api, seedDeck } from "./helpers.js";
import { sample } from "./sample.js";

test("unconfigured or damaged content never falls through to verification", async () => {
  await expect(
    createDojoServer({
      get db(): never {
        throw Error("storage accessed");
      },
    }),
  ).rejects.toThrow("CONTENT_REQUIRED");
  expect(() => packageProvider(Buffer.from("{}"))).toThrow();
});
test("one API isolates catalogs, checks revisions and admits just the selected definitions", async () => {
  const db = await createDatabase();
  let server = await createDojoServer({ provider: sample(), db });
  try {
    const publicApi = api(server);
    const catalog = await publicApi("catalog");
    expect(catalog).toMatchObject({ catalogNamespace: "package", contentVersion: "sample-1" });
    expect(JSON.stringify(catalog)).not.toMatch(/"effect"|definitionId|unresolvedCombinations/);
    const { token } = await publicApi("auth/guest", {}, "POST", 201);
    const owner = api(server, token);
    expect(await owner("decks")).toEqual([]);
    const templates = [...server.provider.catalog.presets].sort(
      (x, y) => x.cards.length - y.cards.length,
    );
    const a = await seedDeck(owner, templates[0]!),
      b = await seedDeck(owner, templates[1]!);
    expect(a.revision).toBe(1);
    const pick = { deckId: a.id, revision: 1 };
    const start = {
      A: pick,
      B: pick,
      requestId: "test-1",
      catalogNamespace: "package",
      contentVersion: "sample-1",
      format: "standard",
    };
    await owner("matches/mirror", { ...start, seed: 123 }, "POST", 400);
    const { matchId, envelope } = await owner("matches/mirror", start, "POST", 201);
    expect(envelope.observerRole.role).toBe("player");
    expect(envelope.prompt?.kind).toBe("order");
    expect(envelope.observerRole.seat).toBe(
      (await owner("matches/" + matchId + "/view")).envelope.observerRole.seat,
    );
    const row = (await server.coordinator.repo.getMatchRecord(matchId))!;
    expect(row.contentDigest).toHaveLength(64);
    expect(Object.keys(row.openingSnapshot.config.content.prints)).toHaveLength(a.cards.length);
    expect(row.openingSnapshot.config.decks.A).toHaveLength(60);
    const other = api(server, (await publicApi("auth/guest", {}, "POST", 201)).token);
    await other("matches/" + matchId + "/view?as=B", undefined, "GET", 403);
    await other("matches/" + matchId + "/commands?as=A", {}, "POST", 403);
    await other("matches/mirror", start, "POST", 404);
    const asB = await owner("matches/" + matchId + "/view?as=B");
    expect(asB.envelope.view.players.A.hand).toBeNull();
    expect(asB.envelope.observerRole).toEqual({ role: "player", seat: "B" });
    expect(JSON.stringify(asB)).not.toMatch(
      /openingSnapshot|intentDigest|seed|contentDigest|definitionId/,
    );
    await owner("decks/" + a.id, { expectedRevision: 1, name: "edited" }, "PATCH");
    await owner("matches/mirror", { ...start, requestId: "new" }, "POST", 409);
    await owner("matches/mirror", { ...start, A: { ...pick, deckId: b.id } }, "POST", 409);
    expect((await owner("matches/mirror", start, "POST", 201)).matchId).toBe(matchId);
    await server.close();
    server = await createDojoServer({ provider: await verificationProvider(), db });
    await api(server, token)("matches/" + matchId + "/view", undefined, "GET", 404);
    expect(await server.coordinator.repo.listAllActiveMatches()).toEqual([]);
    await server.close();
    // No access to the previous file, deck or public catalog is required.
    await db.db.delete(decks).where(eq(decks.id, a.id));
    server = await createDojoServer({ provider: sample("sample-2", true), db });
    const next = api(server, token);
    expect((await next("matches/mirror", start, "POST", 201)).matchId).toBe(matchId);
    expect((await next("matches/" + matchId + "/view?as=B")).envelope).toMatchObject({
      view: asB.envelope.view,
    });
    await next("matches/" + matchId + "/concede?as=B", {});
    expect((await next("matches/" + matchId + "/replay")).result.winner).toBe("A");
    const history = await server.coordinator.repo.listMatchHistoryForUser(row.seatAUserId);
    expect(history[0]!.match).not.toHaveProperty("stateSnapshot");
    expect(history[0]!.match).not.toHaveProperty("openingSnapshot");
    await db.db
      .update(matches)
      .set({ contentDigest: "0".repeat(64) })
      .where(eq(matches.id, matchId));
    await next("matches/" + matchId + "/replay", undefined, "GET", 409);
  } finally {
    await server.close();
    await db.close();
  }
});
test("pending combinations stop only the affected pair", async () => {
  const server = await createDojoServer({ provider: sample("pending", false, true) });
  try {
    const owner = api(server, (await api(server)("auth/guest", {}, "POST", 201)).token);
    const templates = [...server.provider.catalog.presets].sort(
      (x, y) => x.cards.length - y.cards.length,
    );
    const a = await seedDeck(owner, templates[0]!),
      b = await seedDeck(owner, templates[1]!);
    const pick = { deckId: a.id, revision: 1 };
    const start = {
      A: pick,
      B: pick,
      requestId: "one",
      catalogNamespace: "package",
      contentVersion: "pending",
      format: "standard",
    };
    await owner(
      "matches/mirror",
      { ...start, A: { ...pick, deckId: b.id }, B: { ...pick, deckId: b.id } },
      "POST",
      409,
    );
    await owner("matches/mirror", start, "POST", 201);
    expect(await server.coordinator.repo.listAllActiveMatches()).toHaveLength(1);
  } finally {
    await server.close();
  }
});
