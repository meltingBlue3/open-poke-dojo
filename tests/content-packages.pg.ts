import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { buildPackage } from "../packages/cards/src/index.js";
import { authoringInput } from "../tools/card-content/src/authoring.js";
import { sha256 } from "../tools/card-content/src/hash.js";
import { deriveMembership } from "../tools/card-content/src/membership.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import {
  createDatabase,
  decks,
  eq,
  matches,
  sql,
  type DojoDatabase,
} from "../packages/database/src/index.js";
import { createDojoServer, type DojoServerOptions } from "../apps/server/src/app.js";
import { packageProvider } from "../apps/server/src/content.js";
import { authService, Presence } from "../apps/server/src/sessions/auth.js";
import { platform } from "../apps/server/src/persistence/platform.js";
import { sample } from "../apps/server/test/sample.js";
import { api, registerTestUser, seedDeck } from "../apps/server/test/helpers.js";
import { owner, play } from "../apps/server/test/mirror.js";

let pg: Awaited<ReturnType<typeof temporaryPostgres>>, left: DojoDatabase, right: DojoDatabase;
beforeAll(async () => {
  pg = await temporaryPostgres();
  left = await pg.connect("left");
  right = await pg.connect("right");
  await left.ensureSchema();
});
afterAll(async () => {
  await pg?.close();
});
async function host(db: DojoDatabase, opts: DojoServerOptions = {}) {
  const server = await createDojoServer({
    db,
    provider: sample(),
    nextMatchSeed: () => 425,
    timerConfig: { tickIntervalMs: 60000 },
    ...opts,
  });
  onTestFinished(() => server.close());
  return server;
}

test("reports pg readiness and becomes unavailable when its own pool disconnects", async () => {
  const probeDb = await createDatabase({ connectionString: pg.url("readiness") });
  let closed = false;
  try {
    const server = await host(probeDb);
    expect(await api(server)("health")).toEqual({ ok: true, driver: "pg" });
    await probeDb.close();
    closed = true;
    expect(await api(server)("health", undefined, "GET", 503)).toEqual({ ok: false });
  } finally {
    if (!closed) await probeDb.close();
  }
});

test("two hosts coalesce concurrent starts, reject intent changes and CAS the same deck only once", async () => {
  const one = await host(left),
    two = await host(right);
  const { client, token, input } = await owner(one),
    peer = api(two, token);
  const [a, b] = await Promise.all(
    [client, peer].map((post) => post("matches/mirror", input, "POST", 201)),
  );
  expect(a.matchId).toBe(b.matchId);
  expect(a.envelope).toEqual(b.envelope);
  expect(await one.coordinator.repo.listAllActiveMatches()).toHaveLength(1);
  await peer("matches/mirror", { ...input, spectators: false }, "POST", 409);
  const user = await authService(left).resolve(token);
  const player = await platform(left, new Presence(), one.provider).playable(
    user,
    input.A.deckId,
    "standard",
  );
  const updates = await Promise.all(
    [one, two].map((s, index) =>
      s.app.inject({
        url: "/api/decks/" + input.A.deckId,
        method: "PATCH",
        headers: { authorization: "Bearer " + token },
        payload: { expectedRevision: 1, name: "writer-" + index },
      }),
    ),
  );
  expect(updates.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  const [deck] = await left.db.select().from(decks).where(eq(decks.id, input.A.deckId));
  expect(deck!.revision).toBe(2);
  // Both decks were read before the edit. The transaction must still refuse the stale roster.
  await expect(one.coordinator.start(player, player, { mode: "solo_mirror" })).rejects.toThrow(
    "DECK_CHANGED",
  );
  expect(await one.coordinator.repo.listAllActiveMatches()).toHaveLength(1);
  await left.db.delete(decks).where(eq(decks.id, input.A.deckId));
  expect((await peer("matches/mirror", input, "POST", 201)).matchId).toBe(a.matchId);
  await client("matches/" + a.matchId + "/concede?as=B", {});
  expect((await peer("matches/" + a.matchId + "/replay")).result.winner).toBe("A");
});

test("a cold observer waits for an atomic commit, keeps the writer lease and replays a natural ending", async () => {
  const writing = Promise.withResolvers<void>(),
    commit = Promise.withResolvers<void>();
  const one = await host(left, {
      beforeCommitHook: async () => {
        writing.resolve();
        await commit.promise;
      },
    }),
    two = await host(right);
  const { client, token, input } = await owner(one);
  const { matchId: id } = await client("matches/mirror", input, "POST", 201);
  const { act, view, place, path } = play(one, token, id);
  const before = await one.coordinator.repo.getHead(id);
  const sending = act("A", { kind: "order", choice: "first" });
  await writing.promise;
  const reading = play(two, token, id).view("A");
  try {
    await vi.waitFor(
      async () => {
        const wait = await left.db.execute(sql`select a.pid from pg_stat_activity a
    join pg_stat_activity b on b.pid=any(pg_blocking_pids(a.pid))
    where a.application_name='right' and b.application_name='left' and a.wait_event_type='Lock'`);
        expect(wait.rows.length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );
  } finally {
    commit.resolve();
  }
  await sending;
  expect(await reading).toEqual(await view("A"));
  expect(await one.coordinator.repo.getHead(id)).toMatchObject({
    writerLease: before!.writerLease,
    commitVersion: 1,
  });
  await place("A");
  await place("B");
  for (let turn = 1; turn <= 6; turn++) {
    const seat = turn % 2 ? "A" : "B";
    if (turn <= 2) {
      const hand = (await view(seat)).view.players[seat].hand!;
      await act(seat, {
        kind: "attach",
        card: hand.find((c) => c.print === "cn:1")!.ref,
        target: 0,
      });
    }
    await act(seat, turn === 1 ? { kind: "pass" } : { kind: "attack", attack: "slot.bite" });
  }
  const finalCommand = {
    matchId: id,
    commandId: randomUUID(),
    expectedPromptGeneration: (await view("B")).prompt!.generation,
    payload: { type: "decision", decision: { kind: "prize", slot: 0 } },
  };
  const readLog = vi.spyOn(one.coordinator.repo, "getMatchReplay");
  const { status, finalView } = await client(path + "/commands?as=B", finalCommand);
  expect(status).toBe("accepted");
  expect(readLog).not.toHaveBeenCalled();
  readLog.mockRestore();
  expect(finalView).toMatchObject({
    matchMeta: { seat: "B", status: "ended" },
    envelope: {
      observerRole: { role: "player", seat: "B" },
      prompt: null,
      legalActions: [],
      view: { players: { A: { hand: null } }, result: { winner: "B" } },
    },
    result: { winner: "B" },
  });
  const cold = api(two, token);
  const retry = await cold(path + "/commands?as=B", finalCommand);
  expect(retry.status).toBe("idempotent_replay");
  expect(retry.finalView.envelope).toEqual(finalView.envelope);
  expect(retry.finalView.result).toEqual(finalView.result);
  expect((await cold(path + "/replay")).result.winner).toBe("B");
  await left.db.execute(sql`update match_presentation_events set turn=turn+1 where match_id=${id}`);
  await cold(path + "/replay", undefined, "GET", 409);
});

test("replacement state cannot authenticate itself, stale leases cannot pause and an intact opening can resume", async () => {
  const one = await host(left);
  const { client, input } = await owner(one);
  const { matchId: id } = await client("matches/mirror", input, "POST", 201);
  const repo = one.coordinator.repo,
    original = (await repo.getMatchRecord(id))!;
  const snap = {
    ...structuredClone(original.stateSnapshot),
    historyDigest: "substitute",
  };
  const manifest = { ...original.versionManifest, cardSetVersion: "substitute" };
  await left.db
    .update(matches)
    .set({ stateSnapshot: snap, versionManifest: manifest })
    .where(eq(matches.id, id));
  await expect(one.coordinator.recoverMatch(id)).rejects.toThrow();
  expect(await repo.getHead(id)).toMatchObject({ status: "paused_unresolved" });
  expect((await repo.getMatchReplay(id)).result).toBeUndefined();
  await expect(one.coordinator.resume(id)).rejects.toThrow();
  await left.db
    .update(matches)
    .set({ stateSnapshot: original.stateSnapshot, versionManifest: original.versionManifest })
    .where(eq(matches.id, id));
  await one.coordinator.resume(id);
  expect(
    await repo.pauseMatchOnUnresolved({
      matchId: id,
      expectedCommitVersion: 0,
      writerLease: original.writerLease,
      reason: "stale",
    }),
  ).toBe(false);
  await client("matches/" + id + "/concede?as=A", {});
});

test("a new process with only the replacement package can resume a sealed choice and confirm a lost acknowledgement", async () => {
  const one = await host(left);
  const { client, input, token } = await owner(one);
  const { matchId: id } = await client("matches/mirror", input, "POST", 201);
  const { act, view, place, path } = play(one, token, id);
  await act("A", { kind: "order", choice: "first" });
  const peer = await view("B");
  const saved = await place("A");
  const row = (await one.coordinator.repo.getMatchRecord(id))!;
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
 import {createDojoServer,packageProvider} from "./apps/server/dist/index.js";
 import {buildPackage,normalizeHistoricalPackage} from "./packages/cards/dist/index.js";
 import {createHash} from "node:crypto";
 import {readFileSync} from "node:fs";
 const body=JSON.parse(readFileSync("content/packages/sample-1.json","utf8"));
 Object.assign(body, normalizeHistoricalPackage(body));
 delete body.schemaVersion;
 delete body.sha256;
 body.version="replacement";
 body.revisions.find(r=>r.definition.gameplayId==="eevee").definition.name="replacement";
 const provider=packageProvider(buildPackage(body,b=>createHash("sha256").update(b).digest("hex")));
 const server=await createDojoServer({provider,connectionString:process.env.OPD_TEST_DSN});
 try{
   const {envelope}=await server.coordinator.view(process.env.OPD_TEST_MATCH,process.env.OPD_TEST_USER,false,"B");
   console.log(JSON.stringify(envelope));
 } finally{await server.close()}
 `,
    ],
    {
      windowsHide: true,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([k]) => !/^PG|^OPD_|DATABASE_URL/iu.test(k)),
        ),
        OPD_TEST_DSN: pg.url("cold"),
        OPD_TEST_MATCH: id,
        OPD_TEST_USER: row.seatAUserId,
      },
    },
  );
  expect(JSON.parse(stdout)).toEqual(peer);
  const next = await host(right, { provider: sample("new", true) });
  const resumed = api(next, token);
  expect((await resumed(path + "/commands?as=A", saved)).status).toBe("idempotent_replay");
  await play(next, token, id).place("B");
  await resumed(path + "/concede?as=A", {});
  expect((await resumed(path + "/replay")).result.winner).toBe("B");
});

test("host timeout is a durable, independently checked terminal commit", async () => {
  const one = await host(left, { timerConfig: { initialTimerSec: 0, tickIntervalMs: 60000 } });
  const { client, input } = await owner(one);
  const { matchId: id } = await client(
    "matches/mirror",
    { ...input, requestId: randomUUID() },
    "POST",
    201,
  );
  const path = "matches/" + id;
  await client(path + "/concede?as=A", {}, "POST", 409);
  expect((await client(path + "/replay")).matchMeta.reason).toBe("timeout");
  await left.db
    .update(matches)
    .set({ timers: { A: 10, B: 10 } })
    .where(eq(matches.id, id));
  await client(path + "/replay", undefined, "GET", 409);
});

test("the real Standard pairing recovers Ultra Ball payment and private search from a frozen opening on different hosts", async () => {
  const provider = packageProvider(
    readFileSync(new URL("../content/packages/cn-standard-7.2-c.json", import.meta.url)),
  );
  const one = await host(left, { provider });
  const { token } = await registerTestUser(one);
  const client = api(one, token);
  const rosters = await Promise.all(provider.presets.map((preset) => seedDeck(client, preset)));
  function pick(name: string) {
    const d = rosters.find((d) => d.name === name)!;
    return { deckId: d.id, revision: d.revision };
  }
  const { matchId: id } = await client(
    "matches/mirror",
    {
      A: pick("多龙巴鲁托ex"),
      B: pick("沙奈朵ex"),
      requestId: randomUUID(),
      format: "standard",
      catalogNamespace: "package",
      contentVersion: provider.catalog.contentVersion,
    },
    "POST",
    201,
  );
  // The suite's fixed seed deals an Ultra Ball and Psychic Basics to seat B.
  const first = play(one, token, id);
  await first.act("A", { kind: "order", choice: "first" });
  await first.place("A");
  await first.place("B");
  await first.act("A", { kind: "pass" });
  const hand = (await first.view("B")).view.players.B.hand!;
  const ball = hand.find((c) => c.print === "cn:13610")!;
  const original = await first.act("B", { kind: "trainer", cards: [ball.ref] });
  const payment = await first.view("B");
  expect(payment.prompt).toMatchObject({ kind: "select_cards", zone: "hand", exact: 2 });
  expect((await first.view("A")).prompt).toBeNull();

  // The other hosts only know the three-card sample package at startup.
  const two = await host(right),
    second = play(two, token, id);
  expect((await second.view("B")).prompt).toEqual(payment.prompt);
  expect((await api(two, token)(first.path + "/commands?as=B", original)).status).toBe(
    "idempotent_replay",
  );
  const cost = payment.prompt!.options.slice(0, 2);
  const paid = await second.act("B", { kind: "select_cards", cards: cost });
  const search = (await second.view("B")).prompt!;
  expect(search).toMatchObject({ kind: "select_cards", zone: "deck" });
  expect(search.options.length).toBeGreaterThan(0);
  const other = await second.view("A");
  expect(other.view.players.B.hand).toBeNull();
  expect(other.prompt).toBeNull();
  expect(JSON.stringify(other)).not.toMatch(/deck-B-|openingSnapshot|stateSnapshot|contentDigest/);
  const three = await host(left),
    third = play(three, token, id);
  expect((await third.view("B")).prompt).toEqual(search);
  expect((await api(three, token)(first.path + "/commands?as=B", paid)).status).toBe(
    "idempotent_replay",
  );
  const card = search.candidates!.find((c) => c.searchRef === search.options[0])!;
  const action = await third.act("B", { kind: "select_cards", cards: [card.searchRef] });
  const after = await third.view("B");
  expect(after.prompt).toBeNull();
  expect(after.view.players.B.hand!.at(-1)?.print).toBe(card.print);
  expect(after.view.players.B.hand).toHaveLength(hand.length - 2);
  expect((await api(three, token)(first.path + "/commands?as=B", action)).status).toBe(
    "idempotent_replay",
  );
  await api(three, token)(first.path + "/concede?as=B", {});
  expect((await client(first.path + "/replay")).result.winner).toBe("A");
});

test("CSV3C recovers private Prize inspection and its exchange on hosts without the package", async () => {
  const provider = packageProvider(
    readFileSync(new URL("../content/packages/cn-multi-7.3-a.json", import.meta.url)),
  );
  const one = await host(left, { provider, nextMatchSeed: () => 282632 });
  const { token } = await registerTestUser(one);
  const client = api(one, token);
  async function pick(id: string) {
    const d = await seedDeck(
      client,
      provider.presets.find((p) => p.id === id)!,
    );
    return { deckId: d.id, revision: d.revision };
  }
  const request = {
    A: await pick("lost-zone-box-csv3c"),
    B: await pick("gardevoir-csv3c"),
    requestId: randomUUID(),
    format: "era-csv3c",
    catalogNamespace: "package",
    contentVersion: provider.catalog.contentVersion,
  };
  await client("matches/mirror", { ...request, seed: 42 }, "POST", 400);
  const { matchId: id } = await client("matches/mirror", request, "POST", 201);
  const first = play(one, token, id);
  await first.act("B", { kind: "order", choice: "first" });
  await first.place("A");
  await first.place("B");
  await first.act("B", { kind: "pass" });
  const hand = (await first.view("A")).view.players.A.hand!;
  const open = await first.act("A", {
    kind: "trainer",
    cards: [hand.find((c) => c.print === "cn:10212")!.ref],
  });
  const before = await first.view("A");
  expect(before.prompt).toMatchObject({ zone: "prizes", filterDesc: "exchange_prize" });
  expect(before.prompt!.candidates).toHaveLength(6);
  const chosen = before.prompt!.candidates!.find((c) => c.print === "cn:10954")!;
  const other = await client(first.path + "/view?as=B");
  expect(other.envelope.prompt).toBeNull();
  expect(other.faces).not.toHaveProperty("cn:10954");
  expect(JSON.stringify(other)).not.toMatch(
    /candidates|searchRef|prizes-A-|prizesShuffled|openingSnapshot/,
  );

  const two = await host(right),
    second = play(two, token, id);
  expect(await second.view("A")).toEqual(before);
  const coldApi = api(two, token);
  const opp = await coldApi(first.path + "/view?as=B");
  expect(opp.envelope).toEqual(other.envelope);
  expect(opp.faces).not.toHaveProperty("cn:10954");
  expect((await coldApi(first.path + "/view?as=A")).faces).toHaveProperty("cn:10954");
  const exchange = await second.act("A", { kind: "select_cards", cards: [chosen.searchRef] });
  const after = await second.view("A");
  expect(after.prompt).toBeNull();
  expect(after.view.players.A.prizes).toEqual(Array(6).fill(true));
  expect(after.view.players.A.hand?.at(-1)?.print).toBe("cn:10954");
  expect(after.view.players.A.discard).not.toContain(10212);
  const three = await host(left),
    third = play(three, token, id);
  const resumed = await third.view("A");
  expect(resumed.view).toEqual(after.view);
  expect(resumed.legalActions).toEqual(after.legalActions);
  const cold = api(three, token);
  for (const command of [open, exchange]) {
    const retry = await cold(first.path + "/commands?as=A", command);
    expect(retry.status).toBe("idempotent_replay");
    expect(JSON.stringify(retry)).not.toMatch(/searchRef|prizes-A-|prizesShuffled/);
    expect(await third.view("A")).toEqual(resumed);
  }
  await cold(first.path + "/concede?as=B", {});
  const replay = await cold(first.path + "/replay");
  expect(replay.result.winner).toBe("A");
  expect(JSON.stringify(replay)).not.toMatch(
    /searchRef|prizes-A-|prizesShuffled|openingSnapshot|randomCursor/,
  );
});

test("TAG TEAM history resumes the exact private Tag Call choice on another PostgreSQL host with a different installed package", async () => {
  const provider = packageProvider(
    readFileSync(new URL("../content/packages/cn-multi-7.3-c.json", import.meta.url)),
  );
  const one = await host(left, { provider, nextMatchSeed: () => 232262 });
  const { token } = await registerTestUser(one);
  const client = api(one, token);
  async function pick(id: string) {
    const saved = await seedDeck(
      client,
      provider.presets.find((p) => p.id === id)!,
    );
    return { deckId: saved.id, revision: saved.revision };
  }
  const { matchId: id } = await client(
    "matches/mirror",
    {
      A: await pick("dark-mewtwo-historic"),
      B: await pick("shadow-rider-historic"),
      requestId: randomUUID(),
      catalogNamespace: "package",
      format: "era-tag-team-cde",
      contentVersion: provider.catalog.contentVersion,
    },
    "POST",
    201,
  );
  const first = play(one, token, id);
  const chooseSeat = (await first.view("A")).prompt?.kind === "order" ? "A" : "B";
  await first.act(chooseSeat, { kind: "order", choice: chooseSeat === "A" ? "first" : "second" });
  await first.place("A");
  await first.place("B");
  for (const seat of ["A", "B"] as const) {
    if ((await first.view(seat)).prompt?.kind === "bonus")
      await first.act(seat, { kind: "bonus", count: 0 });
  }
  const hand = (await first.view("A")).view.players.A.hand!;
  const tagCall = hand.find((c) => c.print === "cn:3176");
  expect(tagCall).toBeDefined();
  const issued = await first.act("A", { kind: "trainer", cards: [tagCall!.ref] });
  const before = await first.view("A"),
    otherBefore = await first.view("B");
  expect(before.prompt).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    filterDesc: "tag_team",
    min: 0,
    max: 2,
  });
  expect(otherBefore.prompt).toBeNull();
  const tokenRef = String(before.prompt!.options[0]);
  expect(tokenRef).toBeTruthy();
  expect(JSON.stringify(otherBefore)).not.toContain(tokenRef);
  const afterRestart = play(await host(right), token, id);
  expect(await afterRestart.view("A")).toEqual(before);
  expect(await afterRestart.view("B")).toEqual(otherBefore);
  const picked = await afterRestart.act("A", { kind: "select_cards", cards: [tokenRef] });
  const resumed = await afterRestart.view("A");
  expect(resumed.prompt).toBeNull();
  expect(resumed.view.players.A.hand!.length).toBe(before.view.players.A.hand!.length + 1);
  for (const cmd of [issued, picked]) {
    const retry = await client(first.path + "/commands?as=A", cmd);
    expect(retry.status).toBe("idempotent_replay");
    expect(JSON.stringify(retry)).not.toContain(tokenRef);
  }
  await client(first.path + "/concede?as=B", {});
  const replay = await client(first.path + "/replay");
  expect(replay.result.winner).toBe("A");
  expect(JSON.stringify(replay)).not.toContain(tokenRef);
});

test("A–D historical practice restores Jirachi's private top-five choice from PostgreSQL without the historical package", async () => {
  const provider = packageProvider(
    readFileSync(new URL("../content/packages/cn-multi-7.3-d.json", import.meta.url)),
  );
  const one = await createDojoServer({
    db: left,
    provider,
    nextMatchSeed: () => 232262,
    timerConfig: { tickIntervalMs: 60000 },
  });
  let closed = false;
  onTestFinished(async () => {
    if (!closed) await one.close();
  });
  const { token } = await registerTestUser(one);
  const client = api(one, token);
  async function pick(id: string) {
    const saved = await seedDeck(
      client,
      provider.presets.find((p) => p.id === id)!,
    );
    return { deckId: saved.id, revision: saved.revision };
  }
  const { matchId: id } = await client(
    "matches/mirror",
    {
      A: await pick("blacephalon-historic"),
      B: await pick("adpz-historic"),
      format: "era-blacephalon-adpz-abcd",
      catalogNamespace: "package",
      contentVersion: provider.catalog.contentVersion,
      requestId: randomUUID(),
    },
    "POST",
    201,
  );
  const first = play(one, token, id);
  const chooser = (await first.view("A")).prompt?.kind === "order" ? "A" : "B";
  await first.act(chooser, { kind: "order", choice: chooser === "A" ? "first" : "second" });
  for (const [seat, print] of [
    ["A", "cn:3415"],
    ["B", "cn:177"],
  ] as const) {
    const view = await first.view(seat);
    const card = view.view.players[seat].hand!.find((c) => c.print === print);
    expect(card).toBeDefined();
    expect(view.prompt?.options).toContain(card!.ref);
    await first.act(seat, { kind: "placement", active: card!.ref, bench: [] });
  }
  for (const seat of ["A", "B"] as const) {
    if ((await first.view(seat)).prompt?.kind === "bonus")
      await first.act(seat, { kind: "bonus", count: 0 });
  }
  await first.act("A", { kind: "pass" });
  const issued = await first.act("B", { kind: "ability", target: 0, slot: "F0825" });
  const before = await first.view("B");
  const choice = before.prompt!;
  expect(choice).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    filterDesc: "look_trainer",
    min: 0,
    max: 1,
  });
  expect(choice.candidates).toHaveLength(5);
  const selected = choice.candidates!.find((c) => choice.options.includes(c.searchRef))!;
  expect(selected).toBeDefined();
  const privateRefs = choice.candidates!.map((c) => c.searchRef);
  const opponentBefore = await client(first.path + "/view?as=A");
  expect(opponentBefore.envelope.prompt).toBeNull();
  expect(opponentBefore.envelope.view.players.B.hand).toBeNull();
  expect(JSON.stringify(opponentBefore)).not.toMatch(
    /candidates|searchRef|openingSnapshot|stateSnapshot/,
  );
  const privatePrints = choice
    .candidates!.map((c) => c.print)
    .filter((p) => !opponentBefore.faces[p]);
  expect(privatePrints.length).toBeGreaterThan(0);

  // Close the issuing host before recovery. The replacement has only the
  // unrelated three-card sample package; the ongoing match owns frozen rules and faces.
  await one.close();
  closed = true;
  const two = await host(right);
  expect(two.provider.catalog.contentVersion).not.toBe(provider.catalog.contentVersion);
  const cold = api(two, token),
    resumed = play(two, token, id);
  expect(await resumed.view("B")).toEqual(before);
  const opponentAfter = await cold(first.path + "/view?as=A");
  expect(opponentAfter.envelope).toEqual(opponentBefore.envelope);
  expect(opponentAfter.faces).toEqual(opponentBefore.faces);
  const own = await cold(first.path + "/view?as=B");
  for (const print of privatePrints) expect(own.faces).toHaveProperty(String(print));
  const rejected = await cold(first.path + "/commands?as=B", issued);
  expect(rejected.status).toBe("idempotent_replay");
  const picked = await resumed.act("B", { kind: "select_cards", cards: [selected.searchRef] });
  const settled = await resumed.view("B");
  expect(settled.prompt).toBeNull();
  expect(settled.view.players.B.hand!.length).toBe(before.view.players.B.hand!.length + 1);
  expect(settled.view.players.B.hand!.at(-1)?.print).toBe(selected.print);
  expect(settled.view.players.B.active).toMatchObject({ conditions: { exclusive: "sleep" } });
  const receipt = await cold(first.path + "/commands?as=B", picked);
  expect(receipt.status).toBe("idempotent_replay");
  expect(await resumed.view("B")).toEqual(settled);
  const rival = await cold(first.path + "/view?as=A");
  expect(rival.faces).toHaveProperty(String(selected.print)); // The selected Trainer is revealed.
  for (const print of privatePrints.filter((p) => p !== selected.print))
    expect(rival.faces).not.toHaveProperty(String(print));
  for (const ref of privateRefs) expect(JSON.stringify(rival)).not.toContain(ref);
  await cold(first.path + "/concede?as=A", {});
  const replay = await cold(first.path + "/replay");
  expect(replay.result.winner).toBe("B");
  expect(JSON.stringify(replay)).not.toMatch(/searchRef|openingSnapshot|randomCursor/);
});

test("mounted source-policy era-cs6ac-cs6bc recovers cleanly from PostgreSQL across a live package switch", async () => {
  const derived = deriveMembership(
    authoringInput(resolve(import.meta.dirname, "../content/source")),
    false,
  );
  const provider = packageProvider(buildPackage(derived.body, sha256));
  expect(Object.keys(provider.profiles["era-cs6ac-cs6bc"]!.content.prints)).toHaveLength(237);
  expect(Object.keys(provider.profiles["era-cs1.5c"]!.content.prints)).toHaveLength(212);
  expect(Object.keys(provider.profiles["era-csve1c2"]!.content.prints)).toHaveLength(149);
  expect(Object.keys(provider.profiles["era-csv3c"]!.content.prints)).toHaveLength(157);
  expect(provider.profiles.expanded).toBeUndefined();
  expect(derived.body.formats.find((f) => f.id === "expanded")?.playablePrintIds).toHaveLength(31);

  const one = await createDojoServer({
    db: left,
    provider,
    nextMatchSeed: () => 42,
    timerConfig: { tickIntervalMs: 60000 },
  });
  let closed = false;
  onTestFinished(async () => {
    if (!closed) await one.close();
  });

  const { token } = await registerTestUser(one);
  const client = api(one, token);
  async function pick(id: string) {
    const saved = await seedDeck(
      client,
      provider.presets.find((p) => p.id === id)!,
    );
    return { deckId: saved.id, revision: saved.revision };
  }

  const { matchId: id } = await client(
    "matches/mirror",
    {
      A: await pick("lugia-vstar-historic"),
      B: await pick("fusion-mew-historic"),
      format: "era-cs6ac-cs6bc",
      catalogNamespace: "package",
      contentVersion: provider.catalog.contentVersion,
      requestId: randomUUID(),
    },
    "POST",
    201,
  );
  const first = play(one, token, id);
  const chooser = (await first.view("A")).prompt?.kind === "order" ? "A" : "B";
  await first.act(chooser, { kind: "order", choice: chooser === "A" ? "first" : "second" });
  await first.place("A");
  await first.place("B");
  for (const seat of ["A", "B"] as const) {
    if ((await first.view(seat)).prompt?.kind === "bonus")
      await first.act(seat, { kind: "bonus", count: 0 });
  }
  const passCmd = await first.act("A", { kind: "pass" });
  const beforeA = await first.view("A");
  const beforeB = await first.view("B");

  // Shut down original host and replace with a cold host running a completely different package.
  await one.close();
  closed = true;
  const two = await host(right, { provider: sample("pr3a-swap", true) });
  expect(two.provider.catalog.contentVersion).not.toBe(provider.catalog.contentVersion);
  const resumed = play(two, token, id);
  expect(await resumed.view("A")).toEqual(beforeA);
  const resumedB = await resumed.view("B");
  expect(resumedB.format).toBe("era-cs6ac-cs6bc");
  expect(resumedB.view).toEqual(beforeB.view);
  expect(resumedB.legalActions).toEqual(beforeB.legalActions);
  expect(resumedB.prompt).toEqual(beforeB.prompt);

  const coldApi = api(two, token);
  expect((await coldApi(first.path + "/commands?as=A", passCmd)).status).toBe("idempotent_replay");
  await resumed.act("B", { kind: "pass" });
  await coldApi(first.path + "/concede?as=B", {});
  const replay = await coldApi(first.path + "/replay");
  expect(replay.result.winner).toBe("A");
  expect(JSON.stringify(replay)).not.toMatch(/openingSnapshot|stateSnapshot|randomCursor/);
});
