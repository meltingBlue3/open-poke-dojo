import { createMatch, restoreMatch } from "../packages/engine/dist/index.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, test, onTestFinished } from "vitest";
import {
  sql,
  eq,
  decks,
  matches,
  matchStartRequests,
  matchRepository,
  openingRepository,
  type DojoDatabase,
} from "../packages/database/src/index.js";
import { createRehearsalCoordinator, type OpeningRequest } from "../apps/server/src/index.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { releaseFixture } from "../tools/card-content/test/release-material.js";
import { user, target, publishFixture, makeRequest, fixOpening } from "./bound-fixture.js";

let pg: Awaited<ReturnType<typeof temporaryPostgres>>, fixture: ReturnType<typeof releaseFixture>;
let owner: DojoDatabase, one: DojoDatabase, two: DojoDatabase;
let published: Awaited<ReturnType<typeof publishFixture>>;
beforeAll(async () => {
  pg = await temporaryPostgres();
  fixture = releaseFixture();
  owner = await pg.connect("owner");
  published = await publishFixture(owner, fixture);
  await pg.createRole(owner, "opd_reader");
  // Minimal runtime role. It can lock a selected version but cannot issue a release.
  await owner.db.execute(sql`grant select on content_runtime_versions,decks,matches,
    match_start_requests,match_content_bindings,match_commands,match_results,match_rule_events,match_presentation_events to opd_reader`);
  await owner.db.execute(
    sql`grant execute on function opd_lock_selection(uuid,text,text,text,text,text,text,integer,text) to opd_reader`,
  );
  await owner.db.execute(sql`grant insert on matches,match_start_requests,match_content_bindings,
    match_commands,match_results,match_rule_events,match_presentation_events to opd_reader`);
  await owner.db.execute(
    sql`grant usage on sequence match_commands_id_seq,match_rule_events_id_seq,match_presentation_events_id_seq to opd_reader`,
  );
  await owner.db.execute(
    sql`grant update(initial,status,failure,match_id) on match_start_requests to opd_reader`,
  );
  await owner.db.execute(
    sql`grant update(status,pause_reason,commit_version,writer_lease,state_snapshot,timers,conceded_by,updated_at,ended_at) on matches to opd_reader`,
  );
  await owner.db.execute(
    sql`grant select(user_id,trainer_id,nickname) on trainer_profiles to opd_reader`,
  );
  await owner.db.execute(
    sql`grant execute on function opd_lock_start_participants(text) to opd_reader`,
  );
  one = await pg.connect("left", "opd_reader");
  two = await pg.connect("right", "opd_reader");
}, 180000);
afterAll(async () => {
  fixture?.close();
  await pg?.close();
});
type Game = ReturnType<typeof createRehearsalCoordinator>;
function host(db: DojoDatabase, options: Parameters<typeof createRehearsalCoordinator>[2] = {}) {
  const game = createRehearsalCoordinator(db, target, {
    timerConfig: { tickIntervalMs: 60000 },
    ...options,
  });
  onTestFinished(() => game.close());
  return game;
}
const request = () => makeRequest(owner, published.namespace);
const repo = () => matchRepository(owner, target);
const saved = async (id: string) => (await repo().getMatchRecord(id))!;
const record = async (id: string) => (await openingRepository(owner).evidence(id))!;

test("CP33–36 two hosts share one initial state, conflict by intent and confirm lost commits before mutable deck reads", async () => {
  const input = await request();
  let arrivals = 0;
  const gate = Promise.withResolvers<void>();
  const afterReserve = async () => {
    if (++arrivals === 2) gate.resolve();
    await gate.promise;
  };
  const left = host(one, { openingHooks: { afterReserve } }),
    right = host(two, { openingHooks: { afterReserve } });
  const [a, b] = await Promise.all([left.start(user, input), right.start(user, input)]);
  expect(a.matchId).toBe(b.matchId);
  expect(a.envelope).toEqual(b.envelope);
  expect(JSON.stringify(a)).not.toMatch(
    /seed|candidateDigest|bindingDigest|epoch|catalogNamespace|privateKey/,
  );
  const id = a.matchId;
  expect(await matchRepository(owner).getMatchRecord(id)).toBeUndefined();
  const otherRegistry = createRehearsalCoordinator(two, { ...target, registryId: randomUUID() });
  const lease = (await saved(id)).writerLease;
  await otherRegistry.recoverAllActive();
  await otherRegistry.close();
  expect((await saved(id)).writerLease).toBe(lease);
  await expect(one.db.execute(sql`update decks set updated_at=now()`)).rejects.toMatchObject({
    cause: { code: "42501" },
  });
  const data = await repo().getMatchReplay(id);
  expect(data.commands).toHaveLength(0);
  expect(data.ruleEvents.map((r) => r.event.type)).toEqual(["window", "choice"]);
  expect((await record(id)).binding.material.copies).toHaveLength(120);
  expect((await saved(id)).versionManifest.cardSetVersion).toBe(published.candidate);
  await expect(right.start(user, { ...input, spectators: false })).rejects.toThrow(
    "START_CONFLICT",
  );
  await expect(
    right.start(user, { ...input, A: { ...input.A, revision: input.A.revision + 1 } }),
  ).rejects.toThrow("START_CONFLICT");
  await expect(
    right.start(user, { ...input, mode: "ai_practice", difficulty: "beginner" }),
  ).rejects.toThrow("START_CONFLICT");
  await expect(right.view(id, "outsider", "A")).rejects.toThrow();
  await expect(
    one.db.execute(sql`update match_content_bindings set epoch=17`),
  ).rejects.toMatchObject({ cause: { code: "42501" } });
  await expect(owner.db.execute(sql`delete from match_content_bindings`)).rejects.toThrow();
  await expect(
    owner.db.execute(sql`update match_start_requests set initial=null where match_id=${id}`),
  ).rejects.toThrow();

  const conflict = await request();
  const race = await Promise.allSettled([
    host(one).start(user, conflict),
    host(two).start(user, { ...conflict, spectators: false }),
  ]);
  expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(race.find((r) => r.status === "rejected")?.reason.message).toBe("START_CONFLICT");
  const next = await request();
  let crash = true,
    delivered = 0;
  const broken = host(one, {
    view: () => delivered++,
    openingHooks: {
      afterSnapshot() {
        if (crash) throw Error("injected snapshot fault");
      },
      afterCommit() {
        throw Error("lost acknowledgement");
      },
    },
  });
  await expect(broken.start(user, next)).rejects.toThrow("START_UNCONFIRMED");
  const [pending] = await owner.db
    .select()
    .from(matchStartRequests)
    .where(eq(matchStartRequests.status, "pending"));
  const reserved = pending!.initial!.matchId;
  expect(await repo().getMatchRecord(reserved)).toBeUndefined();
  expect(await openingRepository(owner).evidence(reserved)).toBeUndefined();
  expect(delivered).toBe(0);
  crash = false;
  await expect(broken.start(user, next)).rejects.toThrow("START_UNCONFIRMED");
  await owner.db.delete(decks).where(eq(decks.id, next.A.deckId));
  const retry = await host(two).start(user, next);
  expect(retry.matchId).toBe(reserved);
  expect((await record(reserved)).request.initial).toEqual(pending!.initial);
  expect(await broken.cancel(user, next)).toEqual({ status: "created", matchId: reserved });
});

test("CP40 cancellation, a changed deck revision, wrong namespace and unsupported modes never open a match", async () => {
  const input = await request();
  const cancel = host(two);
  await expect(cancel.start(user, { ...input, seed: 123 } as OpeningRequest)).rejects.toThrow(
    "INVALID_START",
  );
  const early = await request();
  expect(await cancel.cancel(user, early)).toEqual({ status: "terminated" });
  await expect(cancel.start(user, early)).rejects.toThrow("START_CANCELLED");
  const game = host(one, {
    openingHooks: {
      afterInitialize: async () => {
        await cancel.cancel(user, input);
      },
    },
  });
  await expect(game.start(user, input)).rejects.toThrow("START_CANCELLED");
  await expect(cancel.start(user, input)).rejects.toThrow("START_CANCELLED");
  const modified = await request();
  const changing = host(one, {
    openingHooks: {
      afterInitialize: async () => {
        await owner.db
          .update(decks)
          .set({ name: "different" })
          .where(eq(decks.id, modified.B.deckId));
      },
    },
  });
  await expect(changing.start(user, modified)).rejects.toThrow("START_STALE");
  await expect(cancel.start(user, modified)).rejects.toThrow("START_STALE");
  await expect(cancel.start(user, await makeRequest(owner, "source/wrong"))).rejects.toThrow(
    "PAIR_UNAVAILABLE",
  );
  await expect(cancel.start(user, await makeRequest(owner, "legacy_fixture"))).rejects.toThrow(
    "START_STALE",
  );
  await expect(
    cancel.start(user, { ...(await request()), mode: "ai_practice", difficulty: "tactical" }),
  ).rejects.toThrow("NO_APPROVED_CONTENT");
});

function payload(game: Game, id: string) {
  return async (seat: "A" | "B", value: unknown) => {
    const { envelope: e } = await game.view(id, user, seat);
    const command = {
      matchId: id,
      commandId: randomUUID(),
      ...(e.prompt
        ? {
            expectedPromptGeneration: e.prompt.generation,
            payload: { type: "decision", decision: value },
          }
        : { actionToken: e.actionToken, payload: { type: "action", action: value } }),
    };
    expect((await game.submit(id, user, seat, command)).status).toBe("accepted");
    return command;
  };
}
async function fixed(input: OpeningRequest) {
  const game = host(one, { openingHooks: { afterReserve: () => fixOpening(owner) } });
  const { matchId: id } = await game.start(user, input);
  const send = payload(game, id);
  await send("A", { kind: "order", choice: "first" });
  const placement = async (seat: "A" | "B") => {
    const p = (await game.view(id, user, seat)).envelope.prompt!;
    return { kind: "placement", active: p.options[0], bench: [] };
  };
  const other = await placement("B");
  const peer = (await game.view(id, user, "B")).envelope;
  const publicView = (await game.spectate(id, "guest")).envelope;
  await send("A", await placement("A"));
  expect((await game.view(id, user, "B")).envelope).toEqual(peer);
  expect((await game.spectate(id, "guest")).envelope).toEqual(publicView);
  return { id, game, other, send };
}

test("CP44–45 an internally consistent replacement config cannot authenticate itself; stale leases cannot pause", async () => {
  const old = host(one);
  const { matchId: id } = await old.start(user, await request());
  await old.close();
  const original = await saved(id);
  const config = structuredClone(original.stateSnapshot.config);
  const card = Object.values(config.content.definitions).find((d) => d.category === "pokemon")!;
  if (card.category !== "pokemon") throw Error("missing attacker");
  card.attacks[0]!.cost.push(11);
  const forged = createMatch(config).state;
  expect(restoreMatch(forged, forged.config).status).toBe("restored");
  await owner.db
    .update(matches)
    .set({ stateSnapshot: forged, versionManifest: forged.manifest })
    .where(eq(matches.id, id));
  const cold = host(two);
  await expect(cold.view(id, user, "A")).rejects.toThrow();
  expect((await saved(id)).status).toBe("active");
  await cold.recoverAllActive();
  const paused = await saved(id);
  expect(paused.status).toBe("paused_unresolved");
  expect(paused.timers).toEqual(original.timers);
  await expect(cold.resume(id)).rejects.toThrow();
  await owner.db
    .update(matches)
    .set({ stateSnapshot: original.stateSnapshot, versionManifest: original.versionManifest })
    .where(eq(matches.id, id));
  await cold.resume(id);
  expect(
    await repo().pauseMatchOnUnresolved({
      matchId: id,
      expectedCommitVersion: 0,
      writerLease: original.writerLease,
      reason: "stale",
    }),
  ).toBe(false);
  expect((await saved(id)).status).toBe("active");
});

test("CP45 a cold reader waiting on a command sees the complete new version without taking the lease", async () => {
  const waiting = Promise.withResolvers<void>();
  const commit = Promise.withResolvers<void>();
  const writer = host(one, {
    beforeCommitHook: async () => {
      waiting.resolve();
      await commit.promise;
    },
    openingHooks: { afterReserve: () => fixOpening(owner) },
  });
  const reader = host(two);
  const { matchId: id } = await writer.start(user, await request());
  const before = await saved(id);
  const advancing = payload(writer, id)("A", { kind: "order", choice: "first" });
  await waiting.promise;
  const viewing = reader.view(id, user, "A");
  try {
    const deadline = performance.now() + 10000;
    let observed = false;
    while (performance.now() < deadline) {
      const waits = await owner.db.execute(sql`select 1 from pg_stat_activity a
        join pg_stat_activity b on b.pid=any(pg_blocking_pids(a.pid))
        where a.application_name='right' and b.application_name='left' and a.wait_event_type='Lock'`);
      if (waits.rows.length) {
        observed = true;
        break;
      }
    }
    expect(observed).toBe(true);
  } finally {
    commit.resolve();
  }
  await advancing;
  const read = await viewing;
  expect(read.envelope.prompt?.kind).toBe("placement");
  expect(read.envelope).toEqual((await writer.view(id, user, "A")).envelope);
  expect((await saved(id)).writerLease).toBe(before.writerLease);
  expect((await saved(id)).commitVersion).toBe(1);
});

test("CP46 replay natural and host endings", async () => {
  const input = await request();
  const { game, id, other, send } = await fixed(input);
  await send("B", other);
  for (let turn = 1; turn <= 6; turn++) {
    const seat = turn % 2 ? "A" : "B";
    const { envelope: e } = await game.view(id, user, seat);
    if (turn <= 2)
      await send(seat, {
        kind: "attach",
        card: e.view.players[seat].hand!.find((c) => c.print === 1)!.ref,
        target: 0,
      });
    await send(seat, turn === 1 ? { kind: "pass" } : { kind: "attack", attack: "slot.bite" });
  }
  await send("B", { kind: "prize", slot: 0 });
  await game.close();
  const cold = host(two);
  expect((await cold.replay(id, user)).result.winner).toBe("B");
  await owner.db.execute(
    sql`update match_presentation_events set turn=turn+1 where match_id=${id}`,
  );
  await expect(cold.replay(id, user)).rejects.toThrow();
  expect((await saved(id)).status).toBe("ended");
  const concession = await cold.start(user, await request());
  await cold.concede(concession.matchId, user, "A");
  expect((await host(one).replay(concession.matchId, user)).result.winner).toBe("B");
  const timed = host(one, { timerConfig: { initialTimerSec: 0, tickIntervalMs: 60000 } });
  const timedId = (await timed.start(user, await request())).matchId;
  await expect(timed.concede(timedId, user, "A")).rejects.toThrow();
  expect((await repo().getMatchReplay(timedId)).result?.reason).toBe("timeout");
  await cold.replay(timedId, user);
  await owner.db
    .update(matches)
    .set({ timers: { A: 10, B: 10 } })
    .where(eq(matches.id, timedId));
  await expect(cold.replay(timedId, user)).rejects.toThrow();
  expect((await saved(timedId)).status).toBe("ended");
});

test("CP32/37/38/43 a sealed answer and paid private prompt survive switches, missing material and a process restart", async () => {
  const { A, second, change, candidate } = published;
  const input = await request();
  const { game, id, other } = await fixed(input);
  const before = (await game.view(id, user, "B")).envelope;
  const spectator = await game.spectate(id, "guest");
  expect(spectator.envelope.prompt).toBeNull();
  await game.close();
  const B = await second();
  const obsolete = await request();
  const stale = host(two, {
    openingHooks: {
      async afterInitialize() {
        await change("activate", B, 1, A);
        await change("activate", A, 2, B);
      },
    },
  });
  await expect(stale.start(user, obsolete)).rejects.toThrow("START_STALE");
  await expect(stale.start(user, obsolete)).rejects.toThrow("START_STALE");
  await change("activate", B, 3, A);
  const cold = host(two);
  const next = (await cold.start(user, await request())).matchId;
  expect((await record(next)).binding.decisionDigest).toBe(B);
  expect((await record(id)).binding.epoch).toBe(1);
  await cold.recoverAllActive();
  expect((await cold.view(id, user, "B")).envelope).toEqual(before);
  expect((await cold.spectate(id, "guest")).envelope).toEqual(spectator.envelope);
  const send = payload(cold, id);
  await send("B", other);
  const hand = (await cold.view(id, user, "A")).envelope.view.players.A.hand!;
  await send("A", { kind: "trainer", cards: [hand.find((x) => x.print === 881)!.ref] });
  const cost = (await cold.view(id, user, "A")).envelope.prompt!;
  const payment = await send("A", { kind: "select_cards", cards: cost.options.slice(0, 2) });
  const paid = (await cold.view(id, user, "A")).envelope;
  expect(paid.prompt?.kind).toBe("select_cards");
  expect((await cold.view(id, user, "B")).envelope.prompt).toBeNull();
  expect((await cold.spectate(id, "guest")).envelope.prompt).toBeNull();
  const position = await saved(id);
  expect(position.stateSnapshot.players.A.discard).toHaveLength(2);
  await cold.close();
  // Left is outside the transaction with a prepared candidate. Right has
  // inserted its snapshot and must still hold the shared approval lock.
  const observer = await pg.connect("barrier");
  const blocked = Promise.withResolvers<void>();
  const proceed = Promise.withResolvers<void>();
  const race = host(one, {
    openingHooks: {
      async afterInitialize() {
        blocked.resolve();
        await proceed.promise;
      },
    },
  });
  const losingInput = await request();
  const loser = expect(race.start(user, losingInput)).rejects.toThrow("START_STALE");
  await blocked.promise;
  let revoke: ReturnType<typeof change> | undefined;
  const winner = host(two, {
    openingHooks: {
      async afterSnapshot() {
        revoke = change("revoke", B, 4, B);
        const deadline = performance.now() + 10000;
        while (performance.now() < deadline) {
          const waits = await observer.db.execute(sql`select 1 from pg_stat_activity a
        join pg_stat_activity b on b.pid=any(pg_blocking_pids(a.pid))
        where a.application_name='owner' and b.application_name='right' and a.wait_event_type='Lock'`);
          if (waits.rows.length) return;
        }
        throw Error("No revocation waiting on the start transaction");
      },
    },
  });
  try {
    const opened = await winner.start(user, await request());
    await revoke;
    expect((await record(opened.matchId)).binding.decisionDigest).toBe(B);
  } finally {
    proceed.resolve();
  }
  await loser;
  await expect(race.start(user, losingInput)).rejects.toThrow("START_STALE");
  await change("revoke", A, 5, null);
  await owner.db.delete(decks).where(eq(decks.id, input.A.deckId));
  const retry = host(one);
  expect((await retry.start(user, input)).matchId).toBe(id);
  await expect(retry.start(user, await request())).rejects.toThrow("NO_APPROVED_CONTENT");

  const original = position.stateSnapshot.config.content.version;
  expect(original).toBe(candidate);
  const [row] = (
    await owner.db.execute(
      sql`select execution from content_candidates where candidate_digest=${candidate}`,
    )
  ).rows;
  async function replace(execution: string) {
    await owner.db.transaction(async (tx) => {
      await tx.execute(sql`alter table content_candidates disable trigger keep_history`);
      await tx.execute(
        sql`update content_candidates set execution=${execution} where candidate_digest=${candidate}`,
      );
      await tx.execute(sql`alter table content_candidates enable trigger keep_history`);
    });
  }
  await replace("{}");
  await retry.recoverAllActive();
  expect((await saved(id)).status).toBe("paused_unresolved");
  expect((await saved(id)).timers).toEqual(position.timers);
  expect((await saved(next)).status).toBe("active");
  await expect(retry.resume(id)).rejects.toThrow();
  await replace(String(row!.execution));
  await retry.resume(id);
  expect((await retry.view(id, user, "A")).envelope).toEqual(paid);
  await retry.close();
  // Only the private DSN travels through the child environment. The child
  // reads installed runtime packages and returns a projected view only.
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {createDatabase} from "./packages/database/dist/index.js";
    import {createRehearsalCoordinator} from "./apps/server/dist/index.js";
    const db=await createDatabase({connectionString:process.env.OPD_ISOLATED_TEST_DSN});
    const game=createRehearsalCoordinator(db,JSON.parse(process.env.OPD_TEST_REGISTRY));
    try {
      await game.recoverAllActive();
      console.log(JSON.stringify((await game.view(process.env.OPD_TEST_MATCH,"trainer","A")).envelope));
    } finally {await game.close();await db.close()}
  `,
    ],
    {
      windowsHide: true,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([k]) => !/^PG|^OPD_|DATABASE_URL/iu.test(k)),
        ),
        OPD_ISOLATED_TEST_DSN: pg.url("fresh", "opd_reader"),
        OPD_TEST_REGISTRY: JSON.stringify(target),
        OPD_TEST_MATCH: id,
      },
    },
  );
  expect(JSON.parse(stdout)).toEqual(paid);
  const final = host(two);
  expect((await final.submit(id, user, "A", payment)).status).toBe("idempotent_replay");
  expect((await saved(id)).commitVersion).toBe(position.commitVersion);
  await payload(final, id)("A", { kind: "select_cards", cards: [] });
  expect((await saved(id)).stateSnapshot.players.A.discard).toHaveLength(3);
}, 180000);
