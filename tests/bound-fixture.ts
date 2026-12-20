import { randomUUID } from "node:crypto";
import {
  sql,
  eq,
  decks,
  matchStartRequests,
  openingRepository,
  type DojoDatabase,
} from "../packages/database/src/index.js";
import { splitMixSeed } from "../packages/engine/dist/index.js";
import type { OpeningRequest } from "../apps/server/src/index.js";
import {
  operator,
  provision,
  solo,
  target,
} from "../tools/card-content/test/release-credentials.js";
import type { releaseFixture } from "../tools/card-content/test/release-material.js";
import { stageRelease } from "../tools/card-content/src/release/index.js";

export async function prepareReleases(
  database: DojoDatabase,
  fixture: ReturnType<typeof releaseFixture>,
) {
  await database.ensureSchema();
  await provision(database);
  const intake = operator("intake"),
    approver = operator("approver"),
    publisher = operator("publisher");
  await intake.grant(database, "register");
  await approver.grant(database, "approve");
  await approver.grant(database, "revoke");
  await publisher.grant(database, "publish");
  const send = (signed: Uint8Array) =>
    stageRelease({ database, realm: "rehearsal", ...fixture.paths }, signed);
  async function approve(
    version: ReturnType<typeof fixture.build>,
    predecessorDecision: string | null,
  ) {
    await send(intake.sign({ action: "register", ...version.pin }));
    return (await send(approver.sign({ action: "approve", ...version.pin, predecessorDecision })))
      .decisionDigest!;
  }
  async function change(
    action: "activate" | "revoke" | "stop",
    decisionDigest: string,
    epoch: number,
    previous: string | null,
  ) {
    const { mode, ...rest } = solo;
    return send(
      (action === "revoke" ? approver : publisher).sign({
        action,
        ...rest,
        decisionDigest,
        expected: [{ mode, epoch, decisionDigest: previous }],
      }),
    );
  }
  return { approve, change };
}
export async function publishFixture(
  database: DojoDatabase,
  fixture: ReturnType<typeof releaseFixture>,
) {
  const { approve, change } = await prepareReleases(database, fixture);
  const a = fixture.build("1");
  const A = await approve(a, null);
  await change("activate", A, 0, null);
  return {
    A,
    change,
    namespace: a.parsed.execution.catalogNamespace,
    candidate: a.candidateDigest,
    second: () => approve(fixture.build("2", a), A),
  };
}
export const user = "trainer";
export async function makeRequest(
  database: DojoDatabase,
  namespace: string,
): Promise<OpeningRequest> {
  const { db } = database;
  await db.execute(sql`insert into users(id) values('trainer') on conflict do nothing`);
  await db.execute(sql`insert into trainer_profiles(user_id,trainer_id,nickname,avatar,cosmetics,settings)
    values ('trainer','T-000001','Test','{}','{}','{}') on conflict do nothing`);
  async function insert(name: string, cards: { printId: number; count: number }[]) {
    const [d] = await db
      .insert(decks)
      .values({
        id: randomUUID(),
        ownerUserId: user,
        ownerTrainerId: "T-000001",
        name,
        catalogNamespace: namespace,
        cards,
        format: "standard",
        accentHex: "#000000",
      })
      .returning();
    return { userId: user, deckId: d!.id, revision: d!.revision };
  }
  const A = await insert("search", [
    { printId: 209, count: 1 },
    { printId: 881, count: 4 },
    { printId: 1, count: 55 },
  ]);
  const B = await insert("basic", [
    { printId: 209, count: 1 },
    { printId: 1, count: 59 },
  ]);
  return {
    requestId: randomUUID(),
    A,
    B,
    mode: solo.mode,
    format: solo.format,
    spectators: true,
    roomCode: null,
    difficulty: null,
  };
}

// Set up a reproducible committed reservation in the test database only.
// The live request format has no random-input field. Both seats have a Basic.
export async function fixOpening(database: DojoDatabase) {
  const [pending] = await database.db
    .select()
    .from(matchStartRequests)
    .where(eq(matchStartRequests.status, "pending"));
  if (!pending) throw Error("expected reservation");
  await openingRepository(database).initialize(pending, {
    matchId: randomUUID(),
    seed: splitMixSeed(425),
  });
}
export { target };

export async function grantMatchAccess(owner: DojoDatabase) {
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
}

// Fault injection for the disposable release cluster only. The DDL and
// update commit together so no other connection can observe an open trigger.
export async function replaceExecution(owner: DojoDatabase, candidate: string, execution: string) {
  await owner.db.transaction(async (tx) => {
    await tx.execute(sql`alter table content_candidates disable trigger keep_history`);
    await tx.execute(
      sql`update content_candidates set execution=${execution} where candidate_digest=${candidate}`,
    );
    await tx.execute(sql`alter table content_candidates enable trigger keep_history`);
  });
}
