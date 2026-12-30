import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createDojoServer, type DojoServer } from "../apps/server/src/app.js";
import { packageProvider } from "../apps/server/src/content.js";
import { isCompatibleVersionManifest } from "../apps/server/src/rooms/recovery.js";
import { sample } from "../apps/server/test/sample.js";
import { owner, play } from "../apps/server/test/mirror.js";
import { api, registerTestUser, seedDeck } from "../apps/server/test/helpers.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { eq, matches, sql, type DojoDatabase } from "../packages/database/src/index.js";
import { buildPackage } from "../packages/cards/src/index.js";
import { chooseObserverInput, policyStreams, policyFacts } from "../tools/simulator/src/index.js";
import { derived } from "../tools/card-content/test/m52a-fixture.js";
import { sha256 } from "../tools/card-content/src/hash.js";

async function captureSizes({ db }: DojoDatabase) {
  // Re-read the actual stored column after each write, including automatic continuations.
  await db.execute(
    sql`create table snapshot_sizes(version int primary key, bytes int, expanded int, turn int)`,
  );
  await db.execute(sql`create function sample_snapshot() returns trigger language plpgsql as $$
    begin
      insert into snapshot_sizes
        select commit_version, pg_column_size(state_snapshot), octet_length(state_snapshot::text),
          (state_snapshot->>'turn')::int from matches where id=new.id;
      return new;
    end $$`);
  await db.execute(sql`create trigger sample_snapshot after insert or update of state_snapshot
      on matches for each row execute function sample_snapshot()`);
}

async function start(server: DojoServer) {
  const { token } = await registerTestUser(server);
  const client = api(server, token);
  const pick = async (name: string) => {
    const deck = await seedDeck(
      client,
      server.provider.presets.find((p) => p.id === name)!,
    );
    return { deckId: deck.id, revision: deck.revision };
  };
  const { matchId } = await client(
    "matches/mirror",
    {
      A: await pick("lugia-vstar-historic"),
      B: await pick("fusion-mew-historic"),
      requestId: randomUUID(),
      catalogNamespace: "package",
      format: "era-cs6ac-cs6bc",
      contentVersion: server.provider.catalog.contentVersion,
    },
    "POST",
    201,
  );
  return (await server.coordinator.repo.getMatchRecord(matchId))!;
}

test("stores bounded snapshots for every real commit through a full match and cold-verifies the ending", async () => {
  const cluster = await temporaryPostgres();
  let server: DojoServer | undefined;
  try {
    const db = await cluster.connect("snapshot-probe");
    await db.ensureSchema();
    await captureSizes(db);
    const provider = packageProvider(buildPackage(derived.body, sha256));
    server = await createDojoServer({ db, provider, nextMatchSeed: () => 42 });
    const { id, seatAUserId, openingSnapshot } = await start(server);
    const streams = policyStreams(42),
      facts = policyFacts(openingSnapshot.config.content);
    const { coordinator } = server;
    for (let i = 0; i < 500; i++) {
      const { envelope: e, matchMeta } = await coordinator.view(id, seatAUserId);
      if (e.view.result) break;
      const seat = matchMeta.seat!;
      const payload = chooseObserverInput(e.view, seat, "tactical", streams[seat], facts);
      const reply = await coordinator.submitCommand(id, seat, {
        matchId: id,
        commandId: randomUUID(),
        payload,
        ...(e.prompt
          ? { expectedPromptGeneration: e.prompt.generation }
          : { actionToken: e.actionToken }),
      });
      expect(reply.status).toBe("accepted");
    }
    const { match, commands, result } = await coordinator.repo.getMatchReplay(id);
    expect(match!.stateSnapshot.turn).toBe(13);
    expect(result).toMatchObject({ reason: "ordinary", winner: "B" });
    const {
      rows: [sizes],
    } = await db.db.execute(sql`select count(*)::int as commits,
      max(bytes) as stored, max(expanded) as expanded,max(turn) as turns from snapshot_sizes`);
    expect(sizes).toMatchObject({ commits: commands.length + 1, turns: 13 });
    expect(sizes!.stored).toBeLessThan(15000);
    expect(sizes!.expanded).toBeLessThan(15000);
    console.info("PG snapshots", sizes);
    const final = await coordinator.view(id, seatAUserId);
    expect(final.result).toEqual(result!.summary);
    expect(final.envelope.view.result?.winner).toBe("B");
    expect(JSON.stringify(final)).not.toMatch(
      /historyDigest|randomRecords|openingSnapshot|stateSnapshot/,
    );
    await db.db
      .execute(sql`update match_commands set receipt=jsonb_set(receipt,'{randomRecords}','[]'::jsonb)
      where match_id=${id} and jsonb_array_length(receipt->'randomRecords')>0`);
    await expect(coordinator.view(id, seatAUserId)).rejects.toThrow();
  } finally {
    await server?.close();
    await cluster.close();
  }
}, 90000);

test("pauses on an unsupported snapshot version without rewriting the sealed opening or log", async () => {
  const cluster = await temporaryPostgres();
  let server: DojoServer | undefined;
  try {
    const db = await cluster.connect("legacy");
    await db.ensureSchema();
    server = await createDojoServer({ db, provider: sample(), nextMatchSeed: () => 425 });
    const { coordinator } = server,
      { repo } = coordinator;
    const { token, client, input } = await owner(server);
    const { matchId: id } = await client("matches/mirror", input, "POST", 201);
    const live = play(server, token, id);
    await live.act("A", { kind: "order", choice: "first" });
    await live.place("A");
    const before = await repo.getMatchReplay(id);
    const versionManifest = { ...before.match!.versionManifest, stateSchemaVersion: "4" };
    await db.db.update(matches).set({ versionManifest }).where(eq(matches.id, id));
    await expect(coordinator.recoverMatch(id)).rejects.toThrow();
    const after = await repo.getMatchReplay(id);
    expect(after.match).toMatchObject({
      status: "paused_unresolved",
      versionManifest,
      stateSnapshot: before.match!.stateSnapshot,
      openingSnapshot: before.match!.openingSnapshot,
      commitVersion: before.match!.commitVersion,
    });
    expect(after.commands).toEqual(before.commands);
    expect(after.ruleEvents).toEqual(before.ruleEvents);
    expect(after.presentationEvents).toEqual(before.presentationEvents);
  } finally {
    await server?.close();
    await cluster.close();
  }
});

test.each([
  { stateSchemaVersion: "4" },
  { stateSchemaVersion: "5" }, // Pre-M3b numeric print snapshot, same engine version.
  // M7.21 records executing bodies and personal turn history.
  { stateSchemaVersion: "5", engineVersion: "0.5.0" },
  // da8cc3f stored entityAbilityUsed before the optional entry decision. Even a
  // later snapshot has old receipt digests, so skip before claiming a lease.
  { stateSchemaVersion: "5", engineVersion: "0.4.0-stage4" },
])(
  "startup preserves incompatible $stateSchemaVersion/$engineVersion and resumes the current match",
  async (legacy) => {
    const cluster = await temporaryPostgres();
    let server: DojoServer | undefined;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const db = await cluster.connect("mixed-versions");
      const options = { db, provider: sample(), nextMatchSeed: () => 425 };
      server = await createDojoServer(options);
      const startMirror = async (s: DojoServer) => {
        const { token, client, input } = await owner(s);
        const { matchId: id } = await client("matches/mirror", input, "POST", 201);
        const live = play(s, token, id);
        await live.act("A", { kind: "order", choice: "first" });
        await live.place("A");
        return { token, row: (await s.coordinator.repo.getMatchRecord(id))! };
      };
      const { row: old } = await startMirror(server);
      const { row: current, token } = await startMirror(server);
      await server.close();
      server = undefined;
      expect(current.versionManifest.stateSchemaVersion).toBe("6");
      expect(isCompatibleVersionManifest(current.versionManifest)).toBe(true);
      for (const key of [
        "stateSchemaVersion",
        "engineVersion",
        "rulesetVersion",
        "protocolVersion",
      ])
        expect(
          isCompatibleVersionManifest({ ...current.versionManifest, [key]: "incompatible" }),
        ).toBe(false);
      await db.db
        .update(matches)
        .set({ versionManifest: { ...old.versionManifest, ...legacy } })
        .where(eq(matches.id, old.id));
      // xmin also detects a transient lease write even if every column is restored.
      const legacyRow = async () =>
        (
          await db.db.execute(sql`
      select xmin::text, status, writer_lease, commit_version, pause_reason,
        jsonb_send(state_snapshot) as state, jsonb_send(opening_snapshot) as opening
      from matches where id=${old.id}`)
        ).rows[0];
      const before = await legacyRow();
      expect(before).toMatchObject({ status: "active", pause_reason: null });
      server = await createDojoServer(options);
      expect(await legacyRow()).toEqual(before);
      expect(warn.mock.calls).toHaveLength(1);
      expect(warn.mock.calls[0]).toHaveLength(1);
      expect(JSON.parse(warn.mock.calls[0]![0])).toEqual({
        level: 40,
        msg: "skip_incompatible_match_recovery",
        stateSchemaVersion: legacy.stateSchemaVersion,
      });
      const head = await server.coordinator.repo.getHead(current.id);
      expect(head).toMatchObject({ status: "active", commitVersion: current.commitVersion });
      expect(head!.writerLease).not.toBe(current.writerLease);
      await play(server, token, current.id).place("B");
      expect((await server.coordinator.repo.getHead(current.id))!.commitVersion).toBeGreaterThan(
        current.commitVersion,
      );
    } finally {
      warn.mockRestore();
      await server?.close();
      await cluster.close();
    }
  },
);
