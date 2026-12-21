import type * as Crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { decks, eq, matches, sql, type DojoDatabase } from "../packages/database/src/index.js";
import { createDojoServer, type DojoServerOptions } from "../apps/server/src/app.js";
import { authService, Presence } from "../apps/server/src/sessions/auth.js";
import { platform } from "../apps/server/src/persistence/platform.js";
import { sample } from "../apps/server/test/sample.js";
import { api } from "../apps/server/test/helpers.js";
import { owner, play } from "../apps/server/test/mirror.js";

vi.mock("node:crypto", async (importOriginal) => {
  const crypto = await importOriginal<typeof Crypto>();
  return { ...crypto, randomInt: (n: number) => (n === 2 ** 32 ? 425 : crypto.randomInt(n)) };
});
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
    timerConfig: { tickIntervalMs: 60000 },
    ...opts,
  });
  onTestFinished(() => server.close());
  return server;
}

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
  const user = await authService(left, one.provider).resolve(token);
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
      await act(seat, { kind: "attach", card: hand.find((c) => c.print === 1)!.ref, target: 0 });
    }
    await act(seat, turn === 1 ? { kind: "pass" } : { kind: "attack", attack: "slot.bite" });
  }
  await act("B", { kind: "prize", slot: 0 });
  const cold = api(two, token);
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
    manifest: { ...original.versionManifest, cardSetVersion: "substitute" },
  };
  snap.config.content.version = "substitute";
  await left.db
    .update(matches)
    .set({ stateSnapshot: snap, versionManifest: snap.manifest })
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
 import {buildPackage} from "./packages/cards/dist/index.js";
 import {createHash} from "node:crypto";
 import {readFileSync} from "node:fs";
 const body=JSON.parse(readFileSync("tools/card-content/examples/starter.json","utf8"));
 body.version="replacement";
 body.cards[1].definition.name="replacement";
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
