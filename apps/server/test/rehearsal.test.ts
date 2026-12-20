import { io, type Socket } from "socket.io-client";
import { randomUUID } from "node:crypto";
import { encodeDeckShare } from "@open-poke-dojo/protocol";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createDatabase, decks, type DojoDatabase } from "@open-poke-dojo/database";
import { fixOpening, publishFixture, target } from "../../../tests/bound-fixture.js";
import { releaseFixture } from "../../../tools/card-content/test/release-material.js";
import { createRehearsalCoordinator, createRehearsalServer } from "../src/index.js";
import { authService } from "../src/sessions/auth.js";

let db: DojoDatabase;
let fixture: ReturnType<typeof releaseFixture>;
let server: Awaited<ReturnType<typeof createRehearsalServer>>;
let published: Awaited<ReturnType<typeof publishFixture>>;
const protocol = { "x-opd-protocol": "2" };
const catalog = "/api/v2/catalog?mode=solo_mirror&format=standard";
const guest = async () => {
  const response = await server.app.inject({
    method: "POST",
    url: "/api/v2/guest",
    headers: protocol,
    payload: {},
  });
  expect(response.statusCode).toBe(201);
  return { ...protocol, authorization: "Bearer " + response.json().token };
};

beforeAll(async () => {
  db = await createDatabase();
  fixture = releaseFixture();
  published = await publishFixture(db, fixture);
  server = await createRehearsalServer(db, target);
}, 180000);
afterAll(async () => {
  await server?.close();
  fixture?.close();
  await db?.close();
});

test("CP50 only the rehearsal registry, negotiated protocol, authenticated session and active scope give a public catalog", async () => {
  for (const other of [
    { ...target, realm: "production" as const },
    { ...target, registryId: randomUUID() },
  ])
    await expect(createRehearsalServer(db, other)).rejects.toThrow("REHEARSAL_REQUIRED");
  const headers = await guest();
  const get = (url: string, auth: Record<string, string>) =>
    server.app.inject({ method: "GET", url, headers: auth });
  expect((await get(catalog, { authorization: headers.authorization })).statusCode).toBe(426);
  expect((await get(catalog, protocol)).statusCode).toBe(401);
  for (const url of [
    catalog.replace("standard", "expanded"),
    catalog.replace("solo_mirror", "friend_room"),
    catalog + "&seed=1",
  ])
    expect((await get(url, headers)).statusCode).toBe(400);
  expect((await get("/api/decks", headers)).statusCode).toBe(404);
  const response = await get(catalog, headers);
  expect(response.statusCode).toBe(200);
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.json()).toEqual({
    ref: {
      protocolVersion: 2,
      catalogNamespace: expect.stringMatching(/^rehearsal\/[0-9a-f]{32}$/u),
      catalogRevision: 1,
      displayRevision: expect.stringMatching(/^[0-9a-f]{32}$/u),
      format: "standard",
      mode: "solo_mirror",
    },
    cards: [
      { printId: 1, available: true, name: "基本草能量", category: "energy", attribute: 1 },
      {
        printId: 209,
        available: true,
        name: "伊布",
        category: "pokemon",
        attribute: 11,
        hp: 60,
        retreat: 1,
        stage: "basic",
        attacks: [{ id: expect.any(String), name: "啃咬", damage: 20, cost: [11] }],
      },
      {
        printId: 881,
        available: true,
        name: "高级球",
        category: "trainer",
        subtype: "item",
        text: expect.stringContaining("2张手牌"),
      },
    ],
  });
  for (const value of [published.namespace, published.A, published.candidate, target.registryId])
    expect(response.body).not.toContain(value);
});

const rows = [
  { printId: 209, count: 1 },
  { printId: 1, count: 59 },
];
type Headers = Awaited<ReturnType<typeof guest>>;
const current = async (headers: Headers) =>
  (await server.app.inject({ url: catalog, headers })).json().ref;
function decksApi(headers: Headers) {
  return (path: string, method: "POST" | "PUT" | "GET" | "DELETE" = "GET", payload?: object) =>
    server.app.inject({
      method,
      headers,
      url: "/api/v2/decks" + path,
      ...(payload ? { payload } : {}),
    });
}
test("CP49 private draft diagnostics, ordered revision writes and stale edits stay scoped to the owner", async () => {
  const alice = await guest(),
    bob = await guest();
  const a = decksApi(alice),
    b = decksApi(bob);
  const ref = await current(alice);
  expect((await a("")).json()).toEqual([]);
  const draft = {
    ...ref,
    cards: [
      { printId: 1, count: 55 },
      { printId: 209, count: 5 },
    ],
  };
  expect((await a("/validate", "POST", draft)).json()).toEqual({
    legal: false,
    total: 60,
    issues: [{ code: "GROUP_LIMIT", line: 2, printId: 209 }, { code: "DECK_INVALID" }],
  });
  const unknown = { ...ref, cards: [{ printId: 9001, count: 1 }] };
  expect((await a("/validate", "POST", unknown)).json().issues).toEqual([
    { code: "UNKNOWN_PRINT", line: 1, printId: 9001 },
  ]);
  expect((await a("", "POST", { ...unknown, name: "unknown" })).statusCode).toBe(400);
  const saved = await a("", "POST", { ...draft, name: "未完成" });
  expect(saved.statusCode).toBe(201);
  const old = saved.json();
  expect(old).toEqual({
    ...draft,
    name: "未完成",
    id: expect.any(String),
    deckRevision: expect.any(Number),
  });
  const key = "/" + old.id;
  const patch = { ...ref, name: "伊布", cards: rows, expectedDeckRevision: old.deckRevision };
  expect((await a("")).json()).toEqual([{ ...old, selectable: false }]);
  expect((await b("")).json()).toEqual([]);
  expect((await b(key, "PUT", patch)).statusCode).toBe(409);
  const updates = await Promise.all([a(key, "PUT", patch), a(key, "PUT", patch)]);
  expect(updates.map((x) => x.statusCode).sort()).toEqual([200, 409]);
  const next = updates.find((x) => x.statusCode === 200)!.json();
  expect(next.deckRevision).toBeGreaterThan(old.deckRevision);
  expect(next.cards).toEqual(rows);
  expect((await a(key, "DELETE", { expectedDeckRevision: old.deckRevision })).statusCode).toBe(409);
  expect((await b(key, "DELETE", { expectedDeckRevision: next.deckRevision })).statusCode).toBe(
    409,
  );
  expect((await a("")).json()).toEqual([{ ...next, selectable: true }]);
  expect((await a(key, "DELETE", { expectedDeckRevision: next.deckRevision })).json()).toEqual({
    deleted: true,
  });
  expect((await a("")).json()).toEqual([]);
});

test("CP22/50 socket subscriptions authenticate a single observer and only invalidate visible projections after commit", async () => {
  const url = await server.listen(0);
  const owner = await guest(),
    other = await guest();
  const ref = await current(owner);
  const deck = (await decksApi(owner)("", "POST", { ...ref, cards: rows, name: "私有" })).json();
  const A = { deckId: deck.id, deckRevision: deck.deckRevision };
  const start = await server.app.inject({
    method: "POST",
    headers: owner,
    url: "/api/v2/matches",
    payload: { requestId: randomUUID(), ref, A, B: A, spectators: true },
  });
  const matchId = start.json().envelope.matchId;
  const sockets: Socket[] = [];
  function subscribe(headers: Headers, as: string, protocolVersion = 2) {
    const s = io(url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      auth: { protocolVersion, matchId, as, token: headers.authorization.slice(7) },
    });
    sockets.push(s);
    return new Promise<Socket>((resolve, reject) => {
      s.once("connect", () => resolve(s));
      s.once("connect_error", reject);
    });
  }
  try {
    await expect(subscribe(other, "A")).rejects.toThrow("Unauthorized");
    await expect(subscribe(other, "spectator", 1)).rejects.toThrow("Unauthorized");
    const watch = await subscribe(other, "spectator");
    const base = "/api/v2/matches/" + matchId;
    const view = async (headers: Headers, as: string) =>
      (await server.app.inject({ url: base + "?as=" + as, headers })).json().envelope;
    const seat = start.json().envelope.prompt ? "A" : "B";
    const current = await view(owner, seat);
    const payload = {
      seat,
      command: {
        commandId: randomUUID(),
        matchId,
        expectedPromptGeneration: current.prompt.generation,
        payload: { type: "decision", decision: { kind: "order", choice: "first" } },
      },
    };
    const send = (headers: Headers) =>
      server.app.inject({ method: "POST", url: base + "/commands", headers, payload });
    const changed = new Promise<unknown[]>((resolve) =>
      watch.once("battle:changed", (...args) => resolve(args)),
    );
    expect((await send(other)).statusCode).toBe(403);
    expect((await send(owner)).json().status).toBe("accepted");
    expect(await changed).toEqual([]);
    expect((await send(owner)).json().status).toBe("idempotent_replay");
    const spectator = await view(other, "spectator");
    expect(spectator.prompt).toBeNull();
    expect(spectator.view.players.A.hand).toBeNull();
    expect(spectator.view.players.B.hand).toBeNull();
  } finally {
    for (const socket of sockets) socket.disconnect();
  }
});

test("CP36/50/52 owner seats, spectators and public replay follow the opening catalog after withdrawal", async () => {
  const owner = await guest(),
    other = await guest();
  const ref = await current(owner);
  const api = decksApi(owner);
  const draft = { ...ref, name: "只应本人可见", cards: rows };
  const deck = (await api("", "POST", draft)).json();
  const A = { deckId: deck.id, deckRevision: deck.deckRevision };
  const request = { requestId: randomUUID(), ref, A, B: A, spectators: true };
  const matches = "/api/v2/matches";
  const start = (payload: object, headers = owner) =>
    server.app.inject({ method: "POST", url: matches, headers, payload });
  for (const extra of [
    { seed: [1, 2, 3, 4] },
    { mode: "ai_practice" },
    { A: { ...A, userId: "other" } },
  ]) {
    expect((await start({ ...request, ...extra })).statusCode).toBe(400);
  }
  expect((await start(request, other)).statusCode).toBe(409);
  const begun = await start(request);
  expect(begun.statusCode).toBe(200);
  const { catalog: source, envelope } = begun.json();
  const id = envelope.matchId;
  const url = matches + "/" + id;
  const get = (headers: Headers, part: string) => server.app.inject({ headers, url: url + part });
  expect(source.ref).toEqual(ref);
  expect(source.cards.map((c: { printId: number }) => c.printId)).toEqual([1, 209, 881]);
  expect(envelope.observerRole).toEqual({ role: "player", seat: "A" });
  expect((await get(other, "?as=B")).statusCode).toBe(403);
  expect((await get(owner, "?as=B")).json().envelope.observerRole).toEqual({
    role: "player",
    seat: "B",
  });
  const watch = await get(other, "?as=spectator");
  expect(watch.json().catalog).toEqual(source);
  expect(watch.json().envelope).toMatchObject({
    observerRole: { role: "spectator" },
    prompt: null,
    legalActions: [],
    view: { players: { A: { hand: null }, B: { hand: null } } },
  });
  for (const x of [begun, watch])
    expect(x.body).not.toMatch(
      /只应本人可见|seed|initial|binding|candidateDigest|decisionDigest|evidence|commitVersion|userId|privateKey|exclusions|receipt/i,
    );
  expect((await start({ ...request, spectators: false })).statusCode).toBe(409);
  const concede = (headers: Headers) =>
    server.app.inject({ url: url + "/concede", headers, method: "POST", payload: { seat: "B" } });
  expect((await concede(other)).statusCode).toBe(403);
  const privateGame = (
    await start({ ...request, requestId: randomUUID(), spectators: false })
  ).json();
  const privateUrl = matches + "/" + privateGame.envelope.matchId;
  expect(
    (await server.app.inject({ url: privateUrl + "?as=spectator", headers: other })).statusCode,
  ).toBe(403);
  await published.change("stop", published.A, ref.catalogRevision, published.A);
  try {
    expect((await server.app.inject({ url: catalog, headers: owner })).json()).toEqual({
      error: "CATALOG_CLOSED",
    });
    expect((await api("")).json()).toEqual([{ ...deck, selectable: false }]);
    expect((await start({ ...request, requestId: randomUUID() })).statusCode).toBe(409);
    expect(
      (await api("/" + deck.id, "DELETE", { expectedDeckRevision: deck.deckRevision })).statusCode,
    ).toBe(200);
    expect((await start(request)).json()).toEqual(begun.json());
    expect((await concede(owner)).json().winner).toBe("A");
    const replay = (await get(other, "/replay")).json();
    expect(replay).toEqual({
      catalog: source,
      result: expect.objectContaining({ winner: "A", matchId: id }),
    });
    expect((await start(request)).json()).toMatchObject({
      catalog: source,
      status: "ended",
      result: replay.result,
    });
    const history = (await server.app.inject({ url: matches, headers: owner })).json();
    expect(history).toContainEqual({ matchId: id, status: "ended", createdAt: expect.any(String) });
    expect((await server.app.inject({ url: matches, headers: other })).json()).toEqual([]);
  } finally {
    await published.change("activate", published.A, ref.catalogRevision + 1, null);
  }
}, 90000);

test("CP49/52 imports must prove a known source and revalidate after a switch, without editing the original", async () => {
  const owner = await guest(),
    api = decksApi(owner);
  const ref = await current(owner);
  const share = { ...ref, cards: rows };
  const code = encodeDeckShare(share);
  const saved = (await api("", "POST", { ...share, name: "原卡组" })).json();
  for (const invalid of [
    "OPD1-9001x1-9002x1",
    JSON.stringify(share),
    encodeDeckShare({ ...share, catalogRevision: 99 }),
    encodeDeckShare({ ...share, catalogNamespace: "rehearsal/" + "0".repeat(32) }),
    encodeDeckShare({ ...share, displayRevision: "f".repeat(32) }),
    encodeDeckShare({ ...ref, cards: [{ printId: 9002, count: 1 }] }),
  ]) {
    const response = await api("/import", "POST", { ref, code: invalid });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "INVALID_SHARE" });
  }
  const B = await published.second();
  await published.change("activate", B, ref.catalogRevision, published.A);
  const next = await current(owner);
  expect(next).toEqual({ ...ref, catalogRevision: ref.catalogRevision + 1 });
  const A = { deckId: saved.id, deckRevision: saved.deckRevision };
  for (const choice of [ref, next, { ...next, displayRevision: "0".repeat(32) }]) {
    const denied = await server.app.inject({
      method: "POST",
      url: "/api/v2/matches",
      headers: owner,
      payload: {
        requestId: randomUUID(),
        ref: choice,
        A,
        B: A,
        spectators: false,
      },
    });
    expect(denied.statusCode).toBe(409);
    expect(denied.json()).toEqual({ error: "MATCH_UNAVAILABLE" });
  }
  expect((await server.app.inject({ url: "/api/v2/matches", headers: owner })).json()).toEqual([]);
  expect((await api("/import", "POST", { ref, code })).json()).toEqual({
    error: "CATALOG_CHANGED",
  });
  expect((await api("/import", "POST", { ref: next, code })).json()).toEqual({
    source: share,
    ref: next,
    check: { legal: true, total: 60, issues: [] },
  });
  const payload = { ...share, name: "待复核", expectedDeckRevision: saved.deckRevision };
  expect((await api("/" + saved.id, "PUT", payload)).json()).toEqual({ error: "CATALOG_CHANGED" });
  expect((await api("")).json()).toEqual([{ ...saved, selectable: false }]);
  const updated = (await api("/" + saved.id, "PUT", { ...payload, ...next })).json();
  expect(updated).toMatchObject({ ...next, name: "待复核", cards: rows });
  expect(updated.deckRevision).toBeGreaterThan(saved.deckRevision);
  const start = {
    requestId: randomUUID(),
    ref: next,
    A: { ...A, deckRevision: updated.deckRevision },
    B: { ...A, deckRevision: updated.deckRevision },
    spectators: false,
  };
  const url = "/api/v2/matches";
  const M = await server.app.inject({ method: "POST", url, headers: owner, payload: start });
  expect(M.statusCode).toBe(200);
  expect(M.json().catalog.ref).toEqual(next);
  const conflict = await server.app.inject({
    method: "POST",
    url,
    headers: owner,
    payload: { ...start, ref },
  });
  expect(conflict.json()).toEqual({ error: "MATCH_UNAVAILABLE" });
  expect(
    (
      await server.app.inject({
        method: "POST",
        url,
        headers: { ...owner, "idempotency-key": "different" },
        payload: start,
      })
    ).statusCode,
  ).toBe(400);
}, 90000);

async function searchTrace(hit: boolean) {
  const owner = await guest(),
    watcher = await guest(),
    api = decksApi(owner);
  const ref = await current(owner);
  const { userId } = await authService(db).resolve(owner.authorization.slice(7));
  const save = async (cards: typeof rows) => {
    const d = (await api("", "POST", { name: "hidden", ...ref, cards })).json();
    return { deckId: d.id, revision: d.deckRevision, userId };
  };
  // With the reserved permutation, indices 0 and 1 are in the opening hand.
  // Index 2 is a face-down prize and 3 is still in the deck at payment.
  const A = await save([
    { printId: 881, count: 1 },
    { printId: 209, count: hit ? 3 : 1 },
    { printId: 1, count: hit ? 56 : 58 },
  ]);
  const B = await save(rows);
  // Only the private test host can seed a reservation. The player route
  // takes over a committed cold start using the same signed catalog.
  const host = createRehearsalCoordinator(db, target, {
    openingHooks: { afterReserve: () => fixOpening(db) },
  });
  const { matchId } = await host
    .start(userId, {
      requestId: randomUUID(),
      expectedCatalog: ref,
      A,
      B,
      mode: "solo_mirror",
      format: "standard",
      spectators: true,
      difficulty: null,
      roomCode: null,
    })
    .finally(() => host.close());
  const base = "/api/v2/matches/" + matchId;
  const view = async (as: string) => {
    const response = await server.app.inject({
      url: base + "?as=" + as,
      headers: as === "spectator" ? watcher : owner,
    });
    expect(response.statusCode).toBe(200);
    return response.json();
  };
  const outside = async () =>
    Promise.all(
      ["B", "spectator"].map(async (as) => {
        const { envelope, ...rest } = await view(as);
        expect(envelope.matchId).toBe(matchId);
        expect(envelope.prompt).toBeNull();
        expect(envelope.legalActions).toEqual([]);
        expect(envelope.view.players.A.hand).toBeNull();
        // Only the random match identifier and real elapsed seconds differ.
        const { matchId: _id, timers: _timers, ...visible } = envelope;
        return { ...rest, envelope: visible };
      }),
    );
  const post = async (payload: object, headers = owner) =>
    server.app.inject({ url: base + "/commands", method: "POST", headers, payload });
  const act = async (seat: "A" | "B", action: object) => {
    const { envelope: e } = await view(seat);
    const command = {
      commandId: randomUUID(),
      matchId,
      ...(e.prompt
        ? {
            expectedPromptGeneration: e.prompt.generation,
            payload: { type: "decision", decision: action },
          }
        : { actionToken: e.actionToken, payload: { type: "action", action } }),
    };
    const input = { seat, command };
    expect((await post(input)).json().status).toBe("accepted");
    return input;
  };
  await act("A", { kind: "order", choice: "first" });
  const spectator = await view("spectator"),
    other = await view("B");
  for (const seat of ["A", "B"] as const) {
    const e = (await view(seat)).envelope;
    await act(seat, { kind: "placement", active: e.prompt.options[0], bench: [] });
    if (seat === "A") {
      expect(await view("B")).toEqual(other);
      expect(await view("spectator")).toEqual(spectator);
    }
  }
  const hand = (await view("A")).envelope.view.players.A.hand;
  const ball = hand.find((card: { print: number }) => card.print === 881);
  const views = [await outside()];
  await act("A", { kind: "trainer", cards: [ball.ref] });
  views.push(await outside());
  const cost = (await view("A")).envelope.prompt;
  const paid = await act("A", { kind: "select_cards", cards: cost.options.slice(0, 2) });
  const before = await view("A");
  expect(before.envelope.prompt).toMatchObject({ kind: "select_cards", zone: "deck" });
  expect(before.envelope.prompt.options).toHaveLength(hit ? 1 : 0);
  views.push(await outside());
  expect(before.envelope.view.players.A.discard).toHaveLength(2);
  expect(before.envelope.view.staging).toHaveLength(1);
  const forbidden = await post(paid, watcher);
  expect(forbidden.statusCode).toBe(403);
  expect(forbidden.json()).toEqual({ error: "REQUEST_REFUSED" });
  await server.close();
  server = await createRehearsalServer(db, target);
  expect((await post(paid)).json().status).toBe("idempotent_replay");
  const restored = await view("A");
  expect(restored.envelope.prompt).toEqual(before.envelope.prompt);
  expect(restored.envelope.view.players.A.discard).toHaveLength(2);
  const resumed = await outside();
  expect(resumed).toEqual(views.at(-1));
  views.push(resumed);
  for (const page of resumed) {
    expect(page.catalog).toEqual(before.catalog);
    expect(JSON.stringify(page)).not.toMatch(
      /candidates|searchRef|binding|seed|commitVersion|decisionDigest|evidence/,
    );
  }
  const finish = await act("A", { kind: "select_cards", cards: [] });
  expect((await post(finish)).json().status).toBe("idempotent_replay");
  const after = await view("A");
  views.push(await outside());
  expect(after.envelope.view.players.A.discard).toHaveLength(3);
  expect(after.envelope.view.staging).toEqual([]);
  expect(after.envelope.prompt).toBeNull();
  await act("A", { kind: "pass" });
  const advanced = await view("B");
  expect(advanced.envelope.view.turn).toBe(2);
  expect(advanced.eventTurns).toEqual([1, 1, 1, 1]);
  const end = await server.app.inject({
    url: base + "/concede",
    method: "POST",
    headers: owner,
    payload: { seat: "B" },
  });
  expect(end.statusCode).toBe(200);
  const replay = await server.app.inject({ url: base + "/replay", headers: watcher });
  expect(replay.json().result.winner).toBe("A");
  expect(replay.body).not.toMatch(/candidates|searchRef|prompt|commandId|binding|commitVersion/);
  const { result, ...archive } = replay.json();
  expect(result.matchId).toBe(matchId);
  const { matchId: _id, ...summary } = result;
  return { views, archive, summary };
}

test("CP20–22 HTTP recovery, retries and public replay cannot distinguish zero-choice searches with and without a target", async () => {
  const miss = await searchTrace(false);
  const hit = await searchTrace(true);
  expect(hit).toEqual(miss);
});

test("CP50 protocol 2 cannot take over a pre-client rehearsal or open a versioned deck without its catalog", async () => {
  const owner = await guest();
  const { userId, trainerId } = await authService(db).resolve(owner.authorization.slice(7));
  const [old] = await db.db
    .insert(decks)
    .values({
      id: randomUUID(),
      catalogNamespace: published.namespace,
      name: "pre-client",
      cards: rows,
      ownerUserId: userId,
      ownerTrainerId: trainerId,
      format: "standard",
      accentHex: "#000000",
    })
    .returning();
  const A = { userId, deckId: old!.id, revision: old!.revision };
  const request = {
    requestId: randomUUID(),
    mode: "solo_mirror" as const,
    format: "standard" as const,
    A,
    B: A,
    difficulty: null,
    roomCode: null,
    spectators: true,
  };
  const host = createRehearsalCoordinator(db, target);
  try {
    const { matchId } = await host.start(userId, request);
    const base = "/api/v2/matches/" + matchId;
    expect(
      (await server.app.inject({ url: base + "?as=A", headers: owner })).statusCode,
    ).toBeGreaterThanOrEqual(400);
    const attempt = await server.app.inject({
      url: base + "/concede",
      method: "POST",
      headers: owner,
      payload: { seat: "B" },
    });
    expect(attempt.statusCode).toBe(403);
    expect((await host.view(matchId, userId, "B")).matchMeta.status).toBe("active");
    const ref = await current(owner);
    const saved = (
      await decksApi(owner)("", "POST", { ...ref, name: "versioned", cards: rows })
    ).json();
    const seat = { userId, deckId: saved.id, revision: saved.deckRevision };
    await expect(
      host.start(userId, { ...request, requestId: randomUUID(), A: seat, B: seat }),
    ).rejects.toThrow("START_STALE");
  } finally {
    await host.close();
  }
});
