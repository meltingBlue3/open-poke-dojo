import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test, expect, onTestFinished } from "vitest";
import { approvedContent } from "../apps/server/src/index.js";
import { sql, type DojoDatabase, type ReleaseReceipt } from "../packages/database/src/index.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { releaseFixture } from "../tools/card-content/test/release-material.js";
import { stageRelease } from "../tools/card-content/src/release/index.js";
import {
  operator,
  provision,
  solo,
  target,
} from "../tools/card-content/test/release-credentials.js";

async function grantAdapter(db: DojoDatabase) {
  await db.db.execute(sql`grant select on content_registry, content_operators, content_grants,
    content_candidates,content_evidence,content_release_events,content_decisions,
    content_authorizations,content_channels,content_notifications to opd_publisher`);
  await db.db
    .execute(sql`grant insert on content_candidates,content_evidence,content_release_events,
    content_decisions,content_authorizations,content_notifications to opd_publisher`);
  await db.db.execute(
    sql`grant update(authorized,generation,last_event) on content_authorizations to opd_publisher`,
  );
  await db.db.execute(
    sql`grant update(epoch,decision_digest,last_event) on content_channels to opd_publisher`,
  );
  await db.db.execute(
    sql`grant execute on function opd_lock_release_grants(text,text) to opd_publisher`,
  );
  await db.db.execute(sql`grant select on content_runtime_versions to opd_reader`);
}

test("a temporary production registry refuses rehearsal signatures and the isolated verifier even with a local grant", async () => {
  const pg = await temporaryPostgres();
  onTestFinished(() => pg.close());
  const fixture = releaseFixture();
  onTestFinished(fixture.close);
  const database = await pg.connect("production-isolation-test");
  await database.ensureSchema();
  const registryId = randomUUID();
  await database.db.execute(
    sql`insert into content_registry(registry_id, realm) values(${registryId},'production')`,
  );
  const intake = operator("local-test-intake");
  await intake.grant(database, "register");
  const command = { action: "register", ...fixture.build("1").pin };
  const submit = (bytes: Uint8Array) =>
    stageRelease({ database, realm: "production", ...fixture.paths }, bytes);
  await expect(submit(intake.sign(command))).rejects.toThrow("RELEASE_FORBIDDEN");
  await expect(
    submit(intake.sign(command, "local-test", { realm: "production", registryId })),
  ).rejects.toThrow("UNAPPROVED_VERIFIER");
  expect(readdirSync(fixture.paths.archive)).toEqual([]);
  expect((await database.db.execute(sql`select * from content_candidates`)).rows).toEqual([]);
  expect((await database.db.execute(sql`select * from content_release_events`)).rows).toEqual([]);
}, 180000);

test("separate publisher processes and runtime credentials switch, roll back and retain two verified versions", async () => {
  const pg = await temporaryPostgres();
  onTestFinished(() => pg.close());
  const fixture = releaseFixture();
  onTestFinished(fixture.close);
  const owner = await pg.connect("bootstrap");
  await owner.ensureSchema();
  await pg.createRole(owner, "opd_publisher");
  await pg.createRole(owner, "opd_reader");
  await grantAdapter(owner);
  await provision(owner);
  const intake = operator("intake"),
    approver = operator("approver"),
    publisher = operator("publisher");
  await intake.grant(owner, "register");
  await approver.grant(owner, "approve");
  await approver.grant(owner, "revoke");
  await publisher.grant(owner, "publish");
  const cli = resolve(import.meta.dirname, "../tools/card-content/dist/cli.js");
  const cwd = dirname(fixture.paths.archive);
  const run = async (action: string, bytes: Uint8Array) => {
    const request = join(cwd, randomUUID() + ".json");
    writeFileSync(request, bytes, { flag: "wx" });
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [cli, action, "--realm", "rehearsal", "--request", request],
      {
        cwd,
        windowsHide: true,
        encoding: "utf8",
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(([k]) => !/^PG|^OPD_|DATABASE_URL/iu.test(k)),
          ),
          OPD_REHEARSAL_DATABASE_URL: pg.url("publisher", "opd_publisher"),
          OPD_REHEARSAL_SOURCE_STORE: fixture.paths.store,
          OPD_REHEARSAL_ARCHIVE: fixture.paths.archive,
          OPD_REHEARSAL_INBOX: fixture.paths.inbox,
        },
      },
    );
    return JSON.parse(stdout) as ReleaseReceipt;
  };
  const app = approvedContent(await pg.connect("server", "opd_reader"), target);
  const current = () => app.resolveForNewMatch(solo);
  expect(await current()).toEqual({ status: "unavailable", code: "NO_APPROVED_CONTENT" });
  const a = fixture.build("1"),
    b = fixture.build("2", a);
  const approve = async (version: typeof a, predecessorDecision: string | null) => {
    const request = intake.sign({ action: "register", ...version.pin });
    const registered = await run("register", request);
    expect(await run("receipt", request)).toEqual(registered);
    const receipt = await run(
      "approve",
      approver.sign({ action: "approve", ...version.pin, predecessorDecision }),
    );
    return receipt.decisionDigest!;
  };
  const A = await approve(a, null);
  const change = (
    action: string,
    decisionDigest: string,
    epoch: number,
    previous: string | null,
  ) => {
    const { mode, ...rest } = solo;
    return (action === "revoke" ? approver : publisher).sign({
      action,
      decisionDigest,
      ...rest,
      expected: [{ mode, epoch, decisionDigest: previous }],
    });
  };
  const first = change("activate", A, 0, null);
  const original = await run("activate", first);
  const opened = await current();
  if (opened.status !== "ready") throw Error(opened.code);
  expect(opened.pin).toMatchObject({
    epoch: 1,
    candidateDigest: a.candidateDigest,
    decisionDigest: A,
  });
  expect(await app.resolveForNewMatch({ ...solo, mode: "online_matchmaking" })).toEqual({
    status: "unavailable",
    code: "NO_APPROVED_CONTENT",
  });
  const B = await approve(b, A);
  expect(await current()).toEqual(opened);
  await run("activate", change("activate", B, 1, A));
  const second = await current();
  if (second.status !== "ready") throw Error(second.code);
  expect(second.pin).toMatchObject({
    epoch: 2,
    candidateDigest: b.candidateDigest,
    decisionDigest: B,
  });
  expect(await run("activate", first)).toEqual(original);
  const restarted = approvedContent(await pg.connect("cold-reader", "opd_reader"), target);
  expect(await restarted.readHistoricalVersion(opened.pin)).toEqual(opened);
  const archived = join(fixture.paths.archive, a.candidateDigest);
  const rollback = change("activate", A, 2, B);
  renameSync(archived, archived + ".offline");
  await expect(run("activate", rollback)).rejects.toThrow("ARCHIVE_UNAVAILABLE");
  expect(await current()).toEqual(second);
  renameSync(archived + ".offline", archived);
  await run("activate", rollback);
  await run("revoke", change("revoke", B, 3, A));
  await expect(run("activate", change("activate", B, 3, A))).rejects.toThrow(/APPROVAL_REVOKED/);
  expect(await current()).toMatchObject({ pin: { epoch: 3, decisionDigest: A } });
  await run("stop", change("stop", A, 3, A));
  expect(await current()).toMatchObject({ code: "NO_APPROVED_CONTENT" });
  renameSync(fixture.paths.archive, fixture.paths.archive + ".offline");
  renameSync(fixture.paths.store, fixture.paths.store + ".offline");
  expect(await restarted.readHistoricalVersion(second.pin)).toEqual(second);

  // Only the owner of this disposable cluster can inject storage damage.
  const damage = async (execution: string) =>
    owner.db.transaction(async (tx) => {
      await tx.execute(sql`alter table content_candidates disable trigger keep_history`);
      await tx.execute(
        sql`update content_candidates set execution=${execution} where candidate_digest=${b.candidateDigest}`,
      );
      await tx.execute(sql`alter table content_candidates enable trigger keep_history`);
    });
  await damage("{}");
  expect(await restarted.readHistoricalVersion(second.pin)).toEqual({
    status: "unavailable",
    code: "RELEASE_INTEGRITY",
  });
  expect(await restarted.readHistoricalVersion(opened.pin)).toEqual(opened);
  await damage(Buffer.from(b.files["execution/content.json"]).toString());
  expect(await restarted.readHistoricalVersion(second.pin)).toEqual(second);
}, 240000);
