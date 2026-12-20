import { expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import {
  sql,
  readMatchTrace,
  releaseRepository,
  releaseReader,
  lockSelection,
  type ReleaseTx,
} from "../src/index.js";
import { temporaryPostgres } from "./cluster.js";
import { installLegacy } from "./legacy-fixture.js";
import { storageFixture, selected, solo } from "./release-fixture.js";

test("PostgreSQL upgrades a legacy deck once across concurrent starts, preserving ordered cards", async () => {
  const pg = await temporaryPostgres();
  try {
    const one = await pg.connect("legacy");
    const two = await pg.connect("upgrade");
    await installLegacy(one);
    await one.db
      .execute(sql`insert into decks(id,owner_user_id,owner_trainer_id,name,format,accent_hex,cards)
      values('old','legacy','trainer','fixture','standard','#000000','[9002,9001,9002]')`);
    await Promise.all([one.ensureSchema(), two.ensureSchema()]);
    expect(
      (await one.db.execute(sql`select cards,catalog_namespace,catalog_ref,revision from decks`))
        .rows,
    ).toEqual([
      {
        cards: [9002, 9001, 9002],
        catalog_namespace: "legacy_fixture",
        catalog_ref: null,
        revision: 1,
      },
    ]);
    await expect(one.db.execute(sql`update decks set catalog_ref='{}'`)).rejects.toThrow();
    await expect(
      one.db.execute(sql`update decks set catalog_namespace='source/fake'`),
    ).rejects.toThrow();
    await one.db.execute(sql`update decks set revision=1 where id='old'`);
    expect(
      (await two.db.execute(sql`select revision from decks`)).rows[0]!.revision,
    ).toBeGreaterThan(1);
    expect((await two.db.execute(sql`select name from opd_migrations order by name`)).rows).toEqual(
      [
        { name: "0000_initial.sql" },
        { name: "0001_content_releases.sql" },
        { name: "0002_match_bindings.sql" },
        { name: "0003_catalog_ref.sql" },
        { name: "0004_content_audit.sql" },
      ],
    );
    expect(
      (
        await one.db.execute(
          sql`select * from content_channels where epoch=0 and decision_digest is null`,
        )
      ).rows,
    ).toHaveLength(8);
  } finally {
    await pg.close();
  }
});

test("CP48 a history reviewer can locate retained approvals without reading decks, snapshots or signing records", async () => {
  const pg = await temporaryPostgres();
  try {
    const owner = await pg.connect("owner");
    await owner.ensureSchema();
    const { release, registryId } = await storageFixture(owner);
    await pg.createRole(owner, "opd_auditor");
    const reviewer = await pg.connect("history", "opd_auditor");
    const { db } = reviewer;
    await owner.db.execute(
      sql`grant select on content_audit_releases,content_audit_matches,content_audit_reservations to opd_auditor`,
    );
    const a = await release("one");
    await expect(
      readMatchTrace(reviewer, { registryId, realm: "rehearsal" }, randomUUID()),
    ).rejects.toThrow("AUDIT_FORBIDDEN");
    expect(
      (
        await db.execute(
          sql`select candidate_digest,decision_digest,authorized from content_audit_releases`,
        )
      ).rows,
    ).toEqual([
      {
        candidate_digest: a.material.candidateDigest,
        decision_digest: a.decisionDigest,
        authorized: true,
      },
    ]);
    for (const table of [
      "matches",
      "decks",
      "match_start_requests",
      "match_content_bindings",
      "match_commands",
      "match_rule_events",
      "match_presentation_events",
      "content_audit_uses",
      "content_runtime_versions",
      "content_release_events",
      "content_evidence",
      "match_results",
    ]) {
      await expect(
        db.execute(sql`select * from ${sql.identifier(table)} limit 1`),
      ).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    await expect(db.execute(sql`update content_channels set epoch=epoch+1`)).rejects.toMatchObject({
      cause: { code: "42501" },
    });
  } finally {
    await pg.close();
  }
});

async function waitForBlocked(tx: ReleaseTx, expected: string[]) {
  const deadline = performance.now() + 10000;
  while (performance.now() < deadline) {
    await tx.execute(sql`select pg_stat_clear_snapshot()`);
    const { rows } = await tx.execute(sql`select application_name as name from pg_stat_activity
      where datname=current_database() and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0`);
    if (expected.every((name) => rows.some((r) => r.name === name))) return;
  }
  throw Error("No observed lock wait: " + expected.join(","));
}

test("PostgreSQL CP41 two blocked writers observe a single predecessor, duplicate submissions return one receipt", async () => {
  const pg = await temporaryPostgres();
  try {
    const [observer, left, right] = await Promise.all(
      ["observer", "left", "right"].map((name) => pg.connect(name)),
    );
    const owner = observer!,
      one = left!,
      two = right!;
    await Promise.all([one.ensureSchema(), two.ensureSchema()]);
    const { release, operation, repo } = await storageFixture(owner);
    const a = await release("A"),
      b = await release("B");
    const first = operation("activate", a.decisionDigest, [selected(0)]);
    const other = operation("activate", b.decisionDigest, [selected(0)]);
    const writers = [releaseRepository(one), releaseRepository(two)] as const;
    let race: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await owner.db.transaction(async (tx) => {
      await tx.execute(sql`select * from content_channels where mode='solo_mirror' for update`);
      race = Promise.allSettled([
        writers[0].switchRelease(first, [a]),
        writers[1].switchRelease(other, [b]),
      ]);
      await waitForBlocked(tx, ["left", "right"]);
    });
    const outcomes = (await race)!;
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      String((outcomes.find((r) => r.status === "rejected") as PromiseRejectedResult).reason),
    ).toContain("CHANNEL_STALE");
    const active = (await repo.channel(solo))!;
    expect(active.epoch).toBe(1);
    const stop = operation("stop", active.decisionDigest!, [selected(1, active.decisionDigest)]);
    const both = await Promise.all(writers.map((w) => w.switchRelease(stop, [])));
    expect(both[0]).toEqual(both[1]);
    expect(await repo.channel(solo)).toMatchObject({ epoch: 2, decisionDigest: null });
    expect(await repo.pendingNotifications()).toHaveLength(2);
  } finally {
    await pg.close();
  }
});

test("PostgreSQL CP37/38 the runtime holds shared locks but cannot grant, publish or read evidence", async () => {
  const pg = await temporaryPostgres();
  try {
    const db = await pg.connect("publisher");
    await db.ensureSchema();
    const { repo, registryId, release, operation } = await storageFixture(db);
    await pg.createRole(db, "opd_reader");
    await db.db.execute(sql`grant select on content_runtime_versions to opd_reader`);
    await db.db.execute(
      sql`grant execute on function opd_lock_selection(uuid,text,text,text,text,text,text,integer,text) to opd_reader`,
    );
    const runtime = await pg.connect("reader", "opd_reader");
    const reader = releaseReader(runtime, { realm: "rehearsal", registryId });
    const a = await release("A"),
      b = await release("B");
    const A = a.decisionDigest,
      B = b.decisionDigest;
    await repo.switchRelease(operation("activate", A, [selected(0)]), [a]);
    const pin = (await reader.active(solo))!.pin;
    for (const query of [
      sql`select * from content_evidence`,
      sql`select * from content_operators`,
      sql`update content_channels set epoch=900`,
      sql`delete from content_authorizations`,
      sql`insert into content_decisions default values`,
    ]) {
      await expect(runtime.db.execute(query)).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    await repo.switchRelease(operation("activate", B, [selected(1, A)]), [a, b]);
    await repo.switchRelease(operation("activate", A, [selected(2, B)]), [a, b]);
    await expect(runtime.db.transaction((tx) => lockSelection(tx, pin))).rejects.toThrow(
      "SELECTION_STALE",
    );
    const current = (await reader.active(solo))!.pin;
    expect(current.epoch).toBe(3);
    let blocked: ReturnType<typeof repo.switchRelease> | undefined;
    await runtime.db.transaction(async (tx) => {
      await lockSelection(tx, current);
      blocked = repo.switchRelease(operation("revoke", A, [selected(3, A)]), []);
      await db.db.transaction((observer) => waitForBlocked(observer, ["publisher"]));
      expect((await reader.active(solo))?.pin).toEqual(current);
    });
    await blocked;
    await expect(runtime.db.transaction((tx) => lockSelection(tx, current))).rejects.toThrow(
      "SELECTION_STALE",
    );
    expect(await reader.active(solo)).toBeUndefined();
    expect((await reader.history(pin))?.pin).toEqual(pin);
    expect((await reader.history(current))?.pin).toEqual(current);
  } finally {
    await pg.close();
  }
});

test.each(["channel", "participant"])(
  "PostgreSQL CP39 an unchanged version expires while the final %s lock is blocked",
  async (resource) => {
    const pg = await temporaryPostgres();
    try {
      const db = await pg.connect("blocker"),
        other = await pg.connect("waiting");
      await db.ensureSchema();
      const { repo, operation, release, registryId } = await storageFixture(db);
      const { rows } = await db.db.execute(
        sql`select clock_timestamp()+interval '3 seconds' as deadline`,
      );
      const effectiveUntil = new Date(String(rows[0]!.deadline)).toISOString();
      const a = await release("limited", { effectiveUntil });
      await repo.switchRelease(operation("activate", a.decisionDigest, [selected(0)]), [a]);
      const reader = releaseReader(other, { realm: "rehearsal", registryId });
      const pin = (await reader.active(solo))!.pin;
      await db.db.execute(sql`insert into users(id) values ('participant')`);
      let result: Promise<unknown> | undefined;
      await db.db.transaction(async (tx) => {
        if (resource === "channel")
          await tx.execute(sql`select * from content_channels where mode='solo_mirror' for update`);
        else await tx.execute(sql`select * from users where id='participant' for update`);
        result = other.db
          .transaction((t) =>
            lockSelection(t, pin, async () => {
              await t.execute(sql`select * from users where id='participant' for update`);
            }),
          )
          .catch((e) => e);
        await waitForBlocked(tx, ["waiting"]);
        expect(
          (await tx.execute(sql`select clock_timestamp()<${effectiveUntil}::timestamptz as early`))
            .rows[0]!.early,
        ).toBe(true);
        await tx.execute(sql`select pg_sleep_until(${effectiveUntil}::timestamptz)`);
      });
      expect(String(await result)).toContain("OUTSIDE_EFFECTIVE_INTERVAL");
      await expect(reader.active(solo)).rejects.toThrow("OUTSIDE_EFFECTIVE_INTERVAL");
      await expect(reader.history(pin)).resolves.toMatchObject({ pin });
      await expect(
        repo.switchRelease(
          operation("activate", a.decisionDigest, [selected(1, a.decisionDigest)]),
          [a],
        ),
      ).rejects.toThrow("OUTSIDE_EFFECTIVE_INTERVAL");
      expect(await repo.channel(solo)).toMatchObject({
        epoch: 1,
        decisionDigest: a.decisionDigest,
      });
    } finally {
      await pg.close();
    }
  },
);

test("an operator grant is held through commit and withdrawn privileges block subsequent writes", async () => {
  const pg = await temporaryPostgres();
  try {
    const owner = await pg.connect("admin");
    await owner.ensureSchema();
    const { operation, release, repo } = await storageFixture(owner);
    const writer = releaseRepository(await pg.connect("writer"));
    const admin = await pg.connect("permission-removal");
    const a = await release("grants");
    const first = operation("activate", a.decisionDigest, [selected(0)]);
    let activation: Promise<unknown> | undefined, withdraw: Promise<unknown> | undefined;
    await owner.db.transaction(async (tx) => {
      await tx.execute(sql`select * from content_authorizations for update`);
      activation = writer.switchRelease(first, [a]).catch((e) => e);
      await waitForBlocked(tx, ["writer"]);
      withdraw = admin.db.execute(sql`delete from content_grants where capability='publish'`).then(
        () => true,
        (e) => e,
      );
      await waitForBlocked(tx, ["writer", "permission-removal"]);
    });
    await expect(activation!).resolves.toMatchObject({ operationId: first.operationId });
    await expect(withdraw!).resolves.toBe(true);
    const stop = operation("stop", a.decisionDigest, [selected(1, a.decisionDigest)]);
    await expect(writer.switchRelease(stop, [])).rejects.toThrow("RELEASE_FORBIDDEN");
    expect(await repo.channel(solo)).toMatchObject({ epoch: 1, decisionDigest: a.decisionDigest });
  } finally {
    await pg.close();
  }
});

test("PostgreSQL CP37 a reader waiting behind a revocation cannot acquire the old selection", async () => {
  const pg = await temporaryPostgres();
  try {
    const owner = await pg.connect("observer");
    await owner.ensureSchema();
    const { operation, release, repo, registryId } = await storageFixture(owner);
    const publisher = releaseRepository(await pg.connect("revoker"));
    const reader = await pg.connect("new-match");
    const a = await release("original"),
      A = a.decisionDigest;
    await repo.switchRelease(operation("activate", A, [selected(0)]), [a]);
    const versions = releaseReader(reader, { realm: "rehearsal", registryId });
    const pin = (await versions.active(solo))!.pin;
    let revoke: Promise<unknown> | undefined, selection: Promise<unknown> | undefined;
    await owner.db.transaction(async (tx) => {
      await tx.execute(sql`select * from content_channels where mode='solo_mirror' for update`);
      revoke = publisher
        .switchRelease(operation("revoke", A, [selected(1, A)]), [])
        .catch((e) => e);
      await waitForBlocked(tx, ["revoker"]);
      selection = reader.db.transaction((t) => lockSelection(t, pin)).catch((e) => e);
      await waitForBlocked(tx, ["revoker", "new-match"]);
    });
    await expect(revoke!).resolves.toMatchObject({ action: "revoke" });
    expect(String(await selection)).toContain("SELECTION_STALE");
    expect(await versions.active(solo)).toBeUndefined();
    expect((await versions.history(pin))?.pin).toEqual(pin);
  } finally {
    await pg.close();
  }
});
