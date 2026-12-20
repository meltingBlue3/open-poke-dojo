import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { beforeAll, afterAll, expect, onTestFinished, test } from "vitest";
import { approvedContent, createRehearsalCoordinator } from "../apps/server/src/index.js";
import { sql, matchRepository, type DojoDatabase } from "../packages/database/src/index.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { releaseFixture } from "../tools/card-content/test/release-material.js";
import { sha256 } from "../tools/card-content/src/hash.js";
import { solo } from "../tools/card-content/test/release-credentials.js";
import {
  fixOpening,
  grantMatchAccess,
  makeRequest,
  prepareReleases,
  replaceExecution,
  target,
  user,
} from "./bound-fixture.js";
import { openSealed, payload, recoverInProcess } from "./bound-actions.js";

let pg: Awaited<ReturnType<typeof temporaryPostgres>>;
let fixture: ReturnType<typeof releaseFixture>;
let owner: DojoDatabase, reader: DojoDatabase;
let releases: Awaited<ReturnType<typeof prepareReleases>>;
let first: ReturnType<typeof fixture.build>, A: string;

beforeAll(async () => {
  pg = await temporaryPostgres();
  owner = await pg.connect("bootstrap");
  fixture = releaseFixture();
  releases = await prepareReleases(owner, fixture);
  await pg.createRole(owner, "opd_reader");
  await grantMatchAccess(owner);
  reader = await pg.connect("game", "opd_reader");
  await pg.createRole(owner, "opd_auditor");
  await owner.db.execute(
    sql`grant select on content_audit_releases,content_audit_matches,content_audit_reservations,content_audit_uses,content_runtime_versions to opd_auditor`,
  );
  const active = () => approvedContent(reader, target).resolveForNewMatch(solo);
  expect(await active()).toMatchObject({ code: "NO_APPROVED_CONTENT" });
  first = fixture.build("1");
  const original = join(fixture.paths.inbox, first.candidateDigest, "execution", "content.json");
  writeFileSync(original, "{}");
  await expect(releases.approve(first, null)).rejects.toThrow();
  expect(await active()).toMatchObject({ code: "NO_APPROVED_CONTENT" });
  writeFileSync(original, first.files["execution/content.json"]);
  A = await releases.approve(first, null);
  expect(await active()).toMatchObject({ code: "NO_APPROVED_CONTENT" });
  await releases.change("activate", A, 0, null);
}, 180000);

afterAll(async () => {
  fixture?.close();
  await pg?.close();
});

function host(options: Parameters<typeof createRehearsalCoordinator>[2] = {}) {
  const game = createRehearsalCoordinator(reader, target, {
    timerConfig: { tickIntervalMs: 60000 },
    ...options,
  });
  onTestFinished(() => game.close());
  return game;
}
const request = () => makeRequest(owner, first.parsed.execution.catalogNamespace);
function audit(
  operation: "impact" | "explain-match",
  value: string,
  options: {
    role?: string;
    registryId?: string;
    realm?: string;
    out?: string;
    noCredential?: boolean;
  } = {},
) {
  const cli = resolve(import.meta.dirname, "../tools/card-content/dist/cli.js");
  const cwd = dirname(fixture.paths.archive);
  const out = options.out ?? join(cwd, randomUUID());
  const task = promisify(execFile)(
    process.execPath,
    [
      cli,
      operation,
      "--realm",
      options.realm ?? "rehearsal",
      "--registry-id",
      options.registryId ?? target.registryId,
      operation === "impact" ? "--candidate-digest" : "--match-id",
      value,
      "--out",
      out,
    ],
    {
      windowsHide: true,
      encoding: "utf8",
      cwd,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([k]) => !/^PG|^OPD_|DATABASE_URL/iu.test(k)),
        ),
        ...(options.noCredential
          ? { OPD_REHEARSAL_DATABASE_URL: pg.url("wrong-fallback", "opd_auditor") }
          : { OPD_REHEARSAL_AUDIT_DATABASE_URL: pg.url("audit", options.role ?? "opd_auditor") }),
        OPD_REHEARSAL_ARCHIVE: fixture.paths.archive,
        OPD_REHEARSAL_SOURCE_STORE: fixture.paths.store,
      },
    },
  );
  return task.then(({ stdout }) => {
    const bytes = readFileSync(join(out, operation + ".json"));
    expect(JSON.parse(stdout)).toEqual({
      schemaVersion: 1,
      operation,
      reportSha256: sha256(bytes),
      authorization: "read_only",
    });
    expect(bytes.toString()).not.toMatch(
      /"seed"|"initial"|"copies"|"deckId"|"decks"|"stateSnapshot"|"userId"|"cards"|"prompt"|"writerLease"|"privateKey"|"creationKey"|"intentDigest"|T-000001/,
    );
    return JSON.parse(bytes.toString());
  });
}

test("CP48 report keeps pending starts, unanswered choices, results, approvals and recovery materials", async () => {
  const game = host();
  const open = await game.start(user, await request());
  const done = await game.start(user, await request());
  await game.concede(done.matchId, user, "A");
  const pending = await request();
  const crash = host({
    openingHooks: {
      afterInitialize() {
        throw Error("interrupted");
      },
    },
  });
  await expect(crash.start(user, pending)).rejects.toThrow("START_UNCONFIRMED");
  const repo = matchRepository(owner, target);
  const previous = await repo.getMatchRecord(open.matchId);
  const report = await audit("impact", first.candidateDigest);
  expect(report).toMatchObject({
    schemaVersion: "impact.v1",
    registryId: target.registryId,
    realm: "rehearsal",
    role: "opd_auditor",
    candidate: {
      candidateDigest: first.candidateDigest,
      revision: "1",
      build: first.parsed.candidate.body.build,
      scope: first.parsed.candidate.body.scope,
      compatibility: { stateSchemaVersion: "4", rngVersion: "xoshiro128ss-v1" },
    },
    successors: [],
    archives: [
      {
        evidenceDigest: first.evidenceDigest,
        archiveDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    ],
    decisions: [{ decisionDigest: A, authorized: true, activeEpoch: 1 }],
    reservations: [
      { reservationRef: expect.stringMatching(/^[a-f0-9]{64}$/), epoch: 1, decisionDigest: A },
    ],
    cleanup: {
      allowed: false,
      blockers: expect.arrayContaining([
        "pending_start",
        "unanswered_choice",
        "active_match",
        "history",
        "result_delivery_unconfirmed",
        "active_approval",
        "archive",
        "program_versions",
      ]),
    },
  });
  expect(report.matches).toHaveLength(2);
  expect(report.matches).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        matchId: open.matchId,
        status: "active",
        awaitingChoice: true,
        resultStored: false,
        linksValid: true,
      }),
      expect.objectContaining({
        matchId: done.matchId,
        status: "ended",
        awaitingChoice: false,
        resultStored: true,
        linksValid: true,
      }),
    ]),
  );
  expect(await repo.getMatchRecord(open.matchId)).toEqual(previous);
  await game.cancel(user, pending);
  expect((await audit("impact", first.candidateDigest)).reservations).toEqual([]);
  await game.close();
  // A seat-only event looks like a real use but cannot contribute to the
  // public timeline. An unknown public slot must never be echoed either.
  const injected = await owner.db.execute<{ id: number }>(sql`
    insert into match_presentation_events(match_id,commit_version,turn,audience,event)
    values(${done.matchId},1,1,'A','{"type":"trainerUsed","seat":"A","prints":[881]}')
    returning id`);
  const eventId = injected.rows[0]!.id;
  try {
    const ended = await audit("explain-match", done.matchId);
    expect(ended.binding).toMatchObject({ status: "ended", resultStored: true });
    expect(ended.publicUses).toEqual([]);
    await owner.db.execute(sql`update match_presentation_events set audience='public',
      event='{"type":"attack","seat":"A","attack":"invalid-slot-marker"}' where id=${eventId}`);
    await expect(audit("explain-match", done.matchId)).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr:
        JSON.stringify({ schemaVersion: 1, operation: "explain-match", error: "AUDIT_INTEGRITY" }) +
        "\n",
    });
  } finally {
    await owner.db.execute(sql`delete from match_presentation_events where id=${eventId}`);
  }

  // An inconsistent retained match must not disappear from the reference list.
  await owner.db.execute(sql`update matches set version_manifest='{}' where id=${done.matchId}`);
  try {
    const damaged = await audit("impact", first.candidateDigest);
    expect(damaged.matches).toContainEqual(
      expect.objectContaining({ matchId: done.matchId, linksValid: false }),
    );
    expect(damaged.cleanup.blockers).toContain("inconsistent_reference");
    await expect(audit("explain-match", done.matchId)).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("AUDIT_INTEGRITY"),
    });
  } finally {
    await owner.db.execute(
      sql`update matches set version_manifest=state_snapshot->'manifest' where id=${done.matchId}`,
    );
  }
  // A damaged mutable row cannot move an immutable binding out of scope or
  // introduce free text into the report.
  await owner.db.execute(sql`update matches set format='expanded' where id=${done.matchId}`);
  await owner.db.execute(
    sql`update matches set status='invalid-status-marker' where id=${open.matchId}`,
  );
  try {
    const damaged = await audit("impact", first.candidateDigest);
    expect(damaged.matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ matchId: done.matchId, linksValid: false }),
        expect.objectContaining({ matchId: open.matchId, linksValid: false, status: null }),
      ]),
    );
    expect(JSON.stringify(damaged)).not.toContain("invalid-status-marker");
    expect(damaged.cleanup.blockers).toContain("inconsistent_reference");
    for (const matchId of [done.matchId, open.matchId]) {
      await expect(audit("explain-match", matchId)).rejects.toMatchObject({
        code: 1,
        stdout: "",
        stderr: expect.stringContaining("AUDIT_INTEGRITY"),
      });
    }
  } finally {
    await owner.db.execute(sql`update matches set format='standard' where id=${done.matchId}`);
    await owner.db.execute(sql`update matches set status='active' where id=${open.matchId}`);
  }
}, 90000);

test("a missing history grant, unknown selector or incorrect environment cannot produce a report", async () => {
  await owner.db.execute(
    sql`revoke select on content_audit_uses,content_runtime_versions from opd_auditor`,
  );
  try {
    expect((await audit("impact", first.candidateDigest)).candidate.candidateDigest).toBe(
      first.candidateDigest,
    );
    // Without the trace grant, do not even distinguish missing match IDs.
    await expect(audit("explain-match", randomUUID())).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("AUDIT_FORBIDDEN"),
    });
  } finally {
    await owner.db.execute(
      sql`grant select on content_audit_uses,content_runtime_versions to opd_auditor`,
    );
  }
  for (const options of [
    { role: "opd_reader" },
    { role: "opd_owner" },
    { noCredential: true },
    { realm: "production" },
    { registryId: randomUUID() },
  ]) {
    const out = join(dirname(fixture.paths.archive), randomUUID());
    await expect(audit("impact", first.candidateDigest, { ...options, out })).rejects.toMatchObject(
      { code: 1, stdout: "", stderr: expect.stringContaining("AUDIT_") },
    );
    expect(existsSync(out)).toBe(false);
  }
  await expect(audit("explain-match", randomUUID())).rejects.toMatchObject({
    code: 1,
    stdout: "",
    stderr: expect.stringContaining("AUDIT_NOT_FOUND"),
  });
  await expect(audit("impact", "0".repeat(64))).rejects.toMatchObject({
    code: 1,
    stdout: "",
    stderr: expect.stringContaining("AUDIT_NOT_FOUND"),
  });
  await expect(audit("explain-match", first.candidateDigest)).rejects.toMatchObject({
    code: 1,
    stdout: "",
    stderr: expect.stringContaining("INVALID_AUDIT_REQUEST"),
  });
}, 90000);

test("CP20/43/48 first release rehearses a private interruption, rollback and both directions of historical inspection", async () => {
  const game = host({ openingHooks: { afterReserve: () => fixOpening(owner) } });
  const { id, other, send } = await openSealed(game, await request());
  await send("B", other);
  const hand = (await game.view(id, user, "A")).envelope.view.players.A.hand!;
  await send("A", { kind: "trainer", cards: [hand.find((c) => c.print === 881)!.ref] });
  const cost = (await game.view(id, user, "A")).envelope.prompt!;
  expect((await audit("explain-match", id)).publicUses).toEqual([]);
  const payment = await send("A", { kind: "select_cards", cards: cost.options.slice(0, 2) });
  const paid = (await game.view(id, user, "A")).envelope;
  expect(paid.prompt?.kind).toBe("select_cards");
  expect((await game.view(id, user, "B")).envelope.prompt).toBeNull();
  expect((await game.spectate(id, "guest")).envelope.prompt).toBeNull();
  await game.close();
  const repo = matchRepository(owner, target);
  const position = (await repo.getMatchRecord(id))!;
  const trace = await audit("explain-match", id);
  expect(trace).toMatchObject({
    schemaVersion: "explain-match.v1",
    registryId: target.registryId,
    realm: "rehearsal",
    role: "opd_auditor",
    binding: {
      matchId: id,
      epoch: 1,
      candidateDigest: first.candidateDigest,
      decisionDigest: A,
      linksValid: true,
    },
    release: {
      evidenceDigest: first.evidenceDigest,
      receiptSha256: first.parsed.ledger.confirmation!.receiptSha256,
      authorized: true,
      source: { kind: "confirmed" },
    },
    mapping: "whole_catalog",
    publicUses: [{ turn: 1, kind: "trainerUsed", printId: 881, slotId: "slot.search" }],
  });
  expect(trace.catalog.map((r: { printId: number }) => r.printId)).toEqual([1, 209, 881]);
  expect(trace.catalog[2]).toMatchObject({
    printId: 881,
    slotKey: "881:T:1",
    memberId: "T0297.2",
    originalOrder: 1,
    sourceFieldPath: "detail.ruleText",
    definitionId: "def.ball",
    slotId: "slot.search",
    callSiteId: "native.search",
    positions: [
      { stepId: "declare" },
      { stepId: "pay" },
      { stepId: "search", branch: "root", nodeIndex: 1 },
      { stepId: "shuffle" },
      { stepId: "finish" },
    ],
  });
  expect(await repo.getMatchRecord(id)).toEqual(position);
  const { archive } = fixture.paths;
  const moved = archive + "-offline";
  renameSync(archive, moved);
  try {
    const out = join(dirname(archive), randomUUID());
    await expect(audit("explain-match", id, { out })).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("AUDIT_ARCHIVE_UNAVAILABLE"),
    });
    expect(existsSync(out)).toBe(false);
    const impact = await audit("impact", first.candidateDigest);
    expect(impact.matches).toContainEqual(trace.binding);
    await expect(
      audit("impact", first.candidateDigest, { out: join(archive, "nested") }),
    ).rejects.toMatchObject({ code: 1 });
    expect(existsSync(archive)).toBe(false);
  } finally {
    renameSync(moved, archive);
  }

  const second = fixture.build("2", first);
  const B = await releases.approve(second, A);
  await releases.change("activate", B, 1, A);
  const newer = host();
  const { matchId: next } = await newer.start(user, await request());
  await newer.close();
  expect((await audit("explain-match", id)).binding).toEqual(trace.binding);
  expect((await audit("impact", second.candidateDigest)).matches).toMatchObject([
    { matchId: next, decisionDigest: B, epoch: 2 },
  ]);
  expect(await recoverInProcess(pg.url("cold", "opd_reader"), id)).toEqual(paid);
  const restored = host();
  await replaceExecution(owner, first.candidateDigest, "{}");
  try {
    await recoverInProcess(pg.url("damaged", "opd_reader"), next);
    expect(await repo.getMatchRecord(id)).toMatchObject({
      status: "paused_unresolved",
      timers: position.timers,
      commitVersion: position.commitVersion,
    });
    expect((await repo.getMatchRecord(next))?.status).toBe("active");
    await expect(restored.resume(id)).rejects.toThrow();
    const impact = await audit("impact", first.candidateDigest);
    expect(impact.successors).toEqual([{ candidateDigest: second.candidateDigest, revision: "2" }]);
    expect(impact.cleanup.blockers).toEqual(
      expect.arrayContaining([
        "paused_match",
        "unanswered_choice",
        "retained_approval",
        "successor_candidate",
      ]),
    );
    await expect(audit("explain-match", id)).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("AUDIT_INTEGRITY"),
    });
    expect((await audit("explain-match", next)).binding.decisionDigest).toBe(B);
  } finally {
    await replaceExecution(
      owner,
      first.candidateDigest,
      Buffer.from(first.files["execution/content.json"]).toString("utf8"),
    );
  }
  await restored.resume(id);
  expect((await restored.view(id, user, "A")).envelope).toEqual(paid);
  expect((await restored.submit(id, user, "A", payment)).status).toBe("idempotent_replay");
  expect((await repo.getMatchRecord(id))?.commitVersion).toBe(position.commitVersion);
  const resume = payload(restored, id);
  await resume("A", { kind: "select_cards", cards: [] });
  expect((await repo.getMatchRecord(id))?.stateSnapshot.players.A.discard).toHaveLength(3);
  await resume("A", { kind: "pass" });
  const energy = (await restored.view(id, user, "B")).envelope.view.players.B.hand!.find(
    (c) => c.print === 1,
  )!;
  await resume("B", { kind: "attach", card: energy.ref, target: 0 });
  await resume("B", { kind: "attack", attack: "slot.bite" });
  await restored.close();

  // The old request is prepared outside the transaction. Its retry must not
  // silently switch to the newly reactivated revision.
  const ready = Promise.withResolvers<void>(),
    proceed = Promise.withResolvers<void>();
  const race = host({
    openingHooks: {
      async afterInitialize() {
        ready.resolve();
        await proceed.promise;
      },
    },
  });
  const stale = await request();
  const start = race.start(user, stale);
  await Promise.race([
    ready.promise,
    start.then(() => {
      throw Error("Expected reservation");
    }),
  ]);
  try {
    const pending = await audit("impact", second.candidateDigest);
    expect(pending.reservations).toMatchObject([{ decisionDigest: B, epoch: 2 }]);
    await releases.change("revoke", B, 2, B);
  } finally {
    proceed.resolve();
  }
  await expect(start).rejects.toThrow("START_STALE");
  await expect(releases.change("activate", B, 3, null)).rejects.toThrow("APPROVAL_REVOKED");
  await expect(race.start(user, await request())).rejects.toThrow("NO_APPROVED_CONTENT");
  await releases.change("activate", A, 3, null);
  await expect(race.start(user, stale)).rejects.toThrow("START_STALE");
  const { matchId: last } = await host().start(user, await request());
  const affected = await audit("impact", second.candidateDigest);
  expect(affected).toMatchObject({
    successors: [],
    candidate: { predecessorDigest: first.candidateDigest },
    reservations: [],
    decisions: [{ decisionDigest: B, authorized: false, activeEpoch: null }],
    matches: [{ matchId: next, epoch: 2, decisionDigest: B }],
    cleanup: { allowed: false },
  });
  expect(await audit("explain-match", next)).toMatchObject({
    binding: { matchId: next, decisionDigest: B, epoch: 2 },
    release: { authorized: false, revision: "2" },
  });
  const original = await audit("explain-match", id);
  expect(original.binding).toEqual({ ...trace.binding, awaitingChoice: false });
  expect(original.catalog).toEqual(trace.catalog);
  expect(original.publicUses).toEqual([
    ...trace.publicUses,
    { turn: 2, kind: "attack", printId: 209, slotId: "slot.bite" },
  ]);
  expect((await audit("explain-match", last)).binding).toMatchObject({
    epoch: 4,
    decisionDigest: A,
  });
  await releases.change("stop", A, 4, A);
  expect(await approvedContent(reader, target).resolveForNewMatch(solo)).toMatchObject({
    code: "NO_APPROVED_CONTENT",
  });
}, 210000);
