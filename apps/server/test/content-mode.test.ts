import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildPackage } from "@open-poke-dojo/cards";
import { createDatabase, decks, eq, matches } from "@open-poke-dojo/database";
import { createDojoServer } from "../src/app.js";
import { packageProvider, verificationProvider } from "../src/content.js";
import { Queue } from "../src/matchmaking/queue.js";
import { platform } from "../src/persistence/platform.js";
import { authService, Presence } from "../src/sessions/auth.js";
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

test("multi-format package exposes formatMeta, enforces era legality and isolates matchmaking queues by era", async () => {
  const raw = JSON.parse(
    readFileSync(
      new URL("../../../tools/card-content/examples/starter.json", import.meta.url),
      "utf8",
    ),
  );
  delete raw.format;
  raw.version = "multi-era-server";
  raw.formats = [
    { id: "standard", name: "当前标准", shortName: "标准" },
    {
      id: "era-csv3c",
      name: "无畏太晶 (CSV3C)",
      shortName: "CSV3C 无畏太晶",
      eraId: "CSV3C",
      startsOn: "2025-05-16",
      legalMarks: ["E", "F", "G"],
    },
  ];
  raw.cards[1].prints.push({ printId: 901, formats: ["era-csv3c"] });
  raw.cards[2].formats = ["era-csv3c"];
  raw.presets = [
    {
      id: "std-plain",
      name: "标准卡组",
      accentHex: "#529e53",
      format: "standard",
      cards: [
        { printId: 209, count: 1 },
        { printId: 1, count: 59 },
      ],
    },
    {
      id: "era-plain",
      name: "CSV3C 卡组",
      accentHex: "#7952a5",
      format: "era-csv3c",
      cards: [
        { printId: 901, count: 1 },
        { printId: 1, count: 59 },
      ],
    },
  ];
  const provider = packageProvider(
    buildPackage(raw, (bytes) => createHash("sha256").update(bytes).digest("hex")),
  );
  const server = await createDojoServer({ provider });
  try {
    const pub = api(server);
    const catalog = await pub("catalog");
    expect(catalog.formats).toEqual(["standard", "era-csv3c"]);
    expect(catalog.formatMeta["era-csv3c"]).toMatchObject({
      name: "无畏太晶 (CSV3C)",
      eraId: "CSV3C",
    });

    const g1 = await pub("auth/guest", {}, "POST", 201);
    const g2 = await pub("auth/guest", {}, "POST", 201);
    const g3 = await pub("auth/guest", {}, "POST", 201);
    const u1 = api(server, g1.token),
      u2 = api(server, g2.token),
      u3 = api(server, g3.token);

    const stdDeck = await seedDeck(u1, provider.catalog.presets[0]!);
    const eraDeckA = await seedDeck(u2, provider.catalog.presets[1]!);
    const eraDeckB = await seedDeck(u3, provider.catalog.presets[1]!);

    // Era deck is rejected under standard format
    const check = await u2(
      "decks/validate",
      { format: "standard", cards: eraDeckA.cards },
      "POST",
      200,
    );
    expect(check.legal).toBe(false);
    expect(check.formatViolations).toEqual([901]);

    // Era mirror works
    const mirror = await u2(
      "matches/mirror",
      {
        A: { deckId: eraDeckA.id, revision: eraDeckA.revision },
        B: { deckId: eraDeckA.id, revision: eraDeckA.revision },
        requestId: "era-mirror-1",
        catalogNamespace: "package",
        contentVersion: "multi-era-server",
        format: "era-csv3c",
      },
      "POST",
      201,
    );
    expect(mirror.envelope.format).toBe("era-csv3c");
    await u2("matches/" + mirror.matchId + "/concede?as=A", {});

    // Queue isolates standard and era-csv3c pools
    const auth = authService(server.db);
    const store = platform(server.db, new Presence(), provider);
    const queue = new Queue(store, server.coordinator);
    const [id1, id2, id3] = await Promise.all([
      auth.resolve(g1.token),
      auth.resolve(g2.token),
      auth.resolve(g3.token),
    ]);
    expect(
      await queue.join(
        { user: id1, deckId: stdDeck.id, socket: "s1", alive: () => true },
        "standard",
      ),
    ).toBeUndefined();
    expect(
      await queue.join(
        { user: id2, deckId: eraDeckA.id, socket: "s2", alive: () => true },
        "era-csv3c",
      ),
    ).toBeUndefined();
    const matched = await queue.join(
      { user: id3, deckId: eraDeckB.id, socket: "s3", alive: () => true },
      "era-csv3c",
    );
    expect(matched).toMatchObject({ format: "era-csv3c", a: id2.trainerId, b: id3.trainerId });
  } finally {
    await server.close();
  }
});
