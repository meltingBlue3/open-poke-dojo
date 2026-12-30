import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { normalizeHistoricalPackage, buildPackage } from "@open-poke-dojo/cards";
import { createDatabase, decks, eq, matches } from "@open-poke-dojo/database";
import { createDojoServer } from "../src/app.js";
import { packageProvider, verificationProvider } from "../src/content.js";
import { Queue } from "../src/matchmaking/queue.js";
import { platform } from "../src/persistence/platform.js";
import { authService, Presence } from "../src/sessions/auth.js";
import { api, seedDeck } from "./helpers.js";
import { sample } from "./sample.js";
import { play } from "./mirror.js";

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
    const templates = [...server.provider.presets].sort((x, y) => x.cards.length - y.cards.length);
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
    const templates = [...server.provider.presets].sort((x, y) => x.cards.length - y.cards.length);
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
    readFileSync(new URL("../../../content/packages/sample-1.json", import.meta.url), "utf8"),
  );
  Object.assign(raw, normalizeHistoricalPackage(raw));
  delete raw.schemaVersion;
  delete raw.sha256;
  const standard = raw.formats[0];
  raw.version = "multi-era-server";
  raw.formats = [
    { ...standard, name: "当前标准" },
    {
      ...structuredClone(standard),
      id: "era-csv3c",
      name: "无畏太晶 (CSV3C)",
      shortName: "CSV3C 无畏太晶",
      eraId: "CSV3C",
      startsOn: "2025-05-16",
      legalMarks: ["E", "F", "G"],
    },
    {
      ...structuredClone(standard),
      id: "era-internal-litmus",
      name: "内部验金",
      audience: "internal",
    },
  ];
  const era = raw.formats[1];
  const eevee = raw.revisions.find(
    (r: { definition: { gameplayId: string } }) => r.definition.gameplayId === "eevee",
  );
  eevee.face = { slotText: { "slot.bite": "当前版本招式说明" } };
  const older = structuredClone(eevee);
  older.definition.definitionId = "D0033.old";
  older.definition.hp = 50;
  older.definition.attacks[0].damage = 10;
  older.face.slotText["slot.bite"] = "历史版本招式说明";
  raw.revisions.push(older);
  era.effectiveDefinitions.find(
    (d: { gameplayId: string }) => d.gameplayId === "eevee",
  ).definitionId = older.definition.definitionId;
  raw.prints.push({
    printId: "cn:901",
    gameplayId: "eevee",
    setCode: "OLD",
    collectorNumber: "091",
  });
  era.playablePrintIds.push("cn:901");
  raw.presets = [
    {
      id: "std-plain",
      name: "标准卡组",
      accentHex: "#529e53",
      format: "standard",
      cards: [
        { printId: "cn:209", count: 1 },
        { printId: "cn:1", count: 59 },
      ],
    },
    {
      id: "era-plain",
      name: "CSV3C 卡组",
      accentHex: "#7952a5",
      format: "era-csv3c",
      cards: [
        { printId: "cn:901", count: 1 },
        { printId: "cn:1", count: 59 },
      ],
    },
  ];
  const provider = packageProvider(
    buildPackage(raw, (bytes) => createHash("sha256").update(bytes).digest("hex")),
  );
  // 425 deals the lone Basic to both players, so the private face is visible without a mulligan.
  const server = await createDojoServer({ provider, nextMatchSeed: () => 425 });
  try {
    const pub = api(server);
    const catalog = await pub("catalog");
    expect(catalog.formats).toEqual(["standard", "era-csv3c"]);
    expect(catalog.formatMeta["era-internal-litmus"]).toBeUndefined();
    await pub("catalog/formats/era-internal-litmus/lookup?ids=cn:209", undefined, "GET", 404);
    expect(catalog.formatMeta["era-csv3c"]).toMatchObject({
      name: "无畏太晶 (CSV3C)",
      eraId: "CSV3C",
    });

    expect(catalog).not.toHaveProperty("cards");
    expect(catalog).not.toHaveProperty("profiles");
    const current = await pub("catalog/formats/standard/lookup?ids=cn:209,cn:901"),
      historical = await pub("catalog/formats/era-csv3c/lookup?ids=cn:209,cn:901");
    expect(current.cards["cn:209"]).toMatchObject({
      hp: 60,
      attacksSummary: [{ damage: 20, text: "当前版本招式说明" }],
    });
    expect(current.cards).not.toHaveProperty("cn:901");
    expect(historical.cards["cn:209"]).toMatchObject({
      hp: 50,
      attacksSummary: [{ damage: 10, text: "历史版本招式说明" }],
    });
    expect(historical.cards["cn:901"]).toMatchObject({
      gameplayId: historical.cards["cn:209"].gameplayId,
      setCode: "OLD",
      collectorNumber: "091",
    });
    expect(JSON.stringify(historical)).not.toMatch(/definitionId|unresolvedCombinations|"effect"/);
    await pub("catalog/formats/era-unknown/lookup?ids=cn:209", undefined, "GET", 404);
    const g1 = await pub("auth/guest", {}, "POST", 201);
    const g2 = await pub("auth/guest", {}, "POST", 201);
    const g3 = await pub("auth/guest", {}, "POST", 201);
    const u1 = api(server, g1.token),
      u2 = api(server, g2.token),
      u3 = api(server, g3.token);

    const stdDeck = await seedDeck(u1, provider.presets[0]!);
    const eraDeckA = await seedDeck(u2, provider.presets[1]!);
    const eraDeckB = await seedDeck(u3, provider.presets[1]!);

    expect(
      (await u2("decks/import", { code: "1 伊布 OLD 091", format: "era-csv3c" })).cards,
    ).toEqual([{ printId: "cn:901", count: 1 }]);
    await u2("decks/import", { code: "1 伊布 OLD 091", format: "standard" }, "POST", 400);
    await u2(
      "decks",
      { name: "wrong pool", cards: eraDeckA.cards, format: "standard" },
      "POST",
      400,
    );
    // Era deck is rejected under standard format
    const check = await u2(
      "decks/validate",
      { format: "standard", cards: eraDeckA.cards },
      "POST",
      200,
    );
    expect(check.legal).toBe(false);
    expect(check.formatViolations).toEqual(["cn:901"]);

    // The same physical list is legal in both formats, but a saved deck is scoped
    // to the profile its owner selected. Switching the match format is not a
    // substitute for choosing another deck/profile.
    const samePrint = await seedDeck(u2, { ...provider.presets[0]!, format: "era-csv3c" });
    const pick = { deckId: samePrint.id, revision: samePrint.revision };
    await u2(
      "matches/mirror",
      {
        A: pick,
        B: pick,
        requestId: "wrong-saved-scope",
        catalogNamespace: "package",
        contentVersion: raw.version,
        format: "standard",
      },
      "POST",
      400,
    );
    // Era mirror works
    const mirror = await u2(
      "matches/mirror",
      {
        A: pick,
        B: pick,
        requestId: "era-mirror-1",
        catalogNamespace: "package",
        contentVersion: "multi-era-server",
        format: "era-csv3c",
      },
      "POST",
      201,
    );
    expect(mirror.envelope.format).toBe("era-csv3c");
    const row = (await server.coordinator.repo.getMatchRecord(mirror.matchId))!;
    expect(row.openingSnapshot.config.content.definitions.eevee?.definitionId).toBe("D0033.old");
    expect(row.openingSnapshot.faces["cn:209"]).toEqual(historical.cards["cn:209"]);
    expect(row.openingSnapshot.faces).not.toHaveProperty("cn:901");
    const setup = play(server, g2.token, mirror.matchId);
    await setup.act(mirror.envelope.observerRole.seat, { kind: "order", choice: "first" });
    const ownView = await u2(setup.path + "/view?as=A");
    expect(ownView.faces["cn:209"]).toEqual(historical.cards["cn:209"]);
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
