import { verificationProvider } from "../src/content.js";
import { expect, it } from "vitest";
import {
  createDatabase,
  eq,
  matches,
  sql,
  matchRuleEvents,
  matchPresentationEvents,
  matchCommands,
  matchResults,
} from "@open-poke-dojo/database";
import {
  type AdvanceInput,
  createMatch,
  hotState,
  replayMatch,
  restoreMatch,
} from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { createDojoServer } from "../src/app.js";
import { player, pair, play, once, submit, command, acting } from "./helpers.js";
it("rolls back the entire transition, serializes racing actions, deduplicates by intent and fences writers", async () => {
  let fault = false;
  const server = await createDojoServer({
    provider: await verificationProvider(),
    beforeCommitHook() {
      if (fault) throw Error("injected");
    },
  });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url);
    const id = await pair(a, b),
      { repo } = server.coordinator;
    const { player: p, v } = await play(a, b, id);
    const before = (await repo.getMatchRecord(id))!;
    let c = command(v);
    async function counts() {
      const db = server.db.db;
      return [
        (await db.select().from(matchRuleEvents)).length,
        (await db.select().from(matchPresentationEvents)).length,
        (await db.select().from(matchCommands)).length,
        (await db.select().from(matchResults)).length,
      ];
    }
    const initial = await counts();
    let views = 0;
    for (const socket of server.io.sockets.sockets.values())
      socket.onAnyOutgoing((event) => {
        if (event === "battle:view") views++;
      });
    fault = true;
    expect((await submit(p, c)).status).toBe("rejected");
    expect(views).toBe(0);
    expect(await counts()).toEqual(initial);
    expect((await repo.getMatchRecord(id))!.commitVersion).toBe(before.commitVersion);
    const fresh = await p.view(id);
    expect(fresh.view).toEqual(v.view);
    c = command(fresh);
    const other = { ...c, commandId: "second" };
    fault = false;
    const replies = await Promise.all([submit(p, c), submit(p, other)]);
    expect(replies.map((r) => r.status)).toEqual(["accepted", "stale"]);
    const after = (await repo.getMatchRecord(id))!;
    expect(after.commitVersion).toBe(before.commitVersion + 1);
    const { player: q, v: next } = await acting(a, b, id);
    const advanced = once(p.socket, "battle:view");
    expect((await submit(q, command(next))).status).toBe("accepted");
    await advanced;
    const current = await p.view(id);
    const view = once<BattleViewEnvelope>(p.socket, "battle:view");
    expect((await submit(p, { ...c, actionToken: "expired" })).status).toBe("idempotent_replay");
    expect((await view).view).toEqual(current.view);
    expect(current.observerVersion).toBeGreaterThan(v.observerVersion);
    expect((await submit(p, { ...command(current), commandId: c.commandId })).status).toBe(
      "command_id_conflict",
    );
    const committed = await counts();
    expect(
      (
        await submit(p, {
          matchId: id,
          commandId: c.commandId,
          actionToken: "expired",
          payload: { type: "action", action: { kind: "attack", attack: "changed" } },
        })
      ).status,
    ).toBe("command_id_conflict");
    const latest = (await repo.getMatchRecord(id))!;
    expect(
      await repo.commitMatchTransition({
        matchId: id,
        expectedCommitVersion: latest.commitVersion,
        writerLease: "obsolete",
        commandId: "old",
        seat: "A",
        inputPayload: (await repo.getMatchReplay(id)).commands[0]!.inputPayload,
        normalizedIntent: "old",
        stateSnapshot: latest.stateSnapshot,
        timers: latest.timers,
        ruleEvents: [],
        presentationEvents: [],
      }),
    ).toEqual({ outcome: "version_conflict" });
    expect(await counts()).toEqual(committed);
    expect((await repo.getMatchRecord(id))!.commitVersion).toBe(latest.commitVersion);
  } finally {
    await server.close();
  }
});
it("recovers a cold match on a fresh server, continues and verifies persisted inputs", async () => {
  const db = await createDatabase();
  let server = await createDojoServer({ provider: await verificationProvider(), db });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url);
    const matchId = await pair(a, b);
    await play(a, b, matchId, 2);
    const before = (await server.coordinator.repo.getMatchRecord(matchId))!;
    for (const key of [
      "config",
      "manifest",
      "instances",
      "events",
      "inputs",
      "receipts",
      "random.records",
      "progress.coins",
      "progress.rps",
    ])
      expect(before.stateSnapshot).not.toHaveProperty(key);
    const view = await a.view(matchId),
      other = await b.view(matchId);
    await server.close();
    server = await createDojoServer({ provider: await verificationProvider(), db });
    const url2 = await server.listen(0),
      a2 = await player(server, url2, a.token),
      b2 = await player(server, url2, b.token);
    const first = once<BattleViewEnvelope>(a2.socket, "battle:view");
    a2.socket.emit("battle:join", { matchId });
    expect((await first).view).toEqual(view.view);
    expect((await b2.view(matchId)).view).toEqual(other.view);
    const after = (await server.coordinator.repo.getMatchRecord(matchId))!;
    expect(after.writerLease).not.toBe(before.writerLease);
    expect(after.commitVersion).toBe(before.commitVersion);
    const opening = before.openingSnapshot.config;
    const archive = await server.coordinator.repo.getMatchReplay(matchId);
    const inputs = archive.commands.map((c) => c.inputPayload as AdvanceInput);
    const prior = replayMatch(opening, inputs);
    if (prior.status !== "insufficient_evidence") throw Error("Invalid log");
    expect(hotState(prior.state)).toEqual(after.stateSnapshot);
    expect(restoreMatch(prior.state, opening).status).toBe("restored");
    const firstRecords = createMatch(opening).state.random.records;
    const persistedRecords = archive.commands.flatMap(
      ({ receipt }) => (receipt as { randomRecords: unknown[] }).randomRecords,
    );
    expect([...firstRecords, ...persistedRecords]).toEqual(prior.state.random.records);
    for (const [i, command] of archive.commands.entries())
      expect(command.receipt).toMatchObject(prior.state.receipts[i]!);
    await play(a2, b2, matchId, 4);
    await b2.request("matches/" + matchId + "/concede", {});
    const { match, result, commands } = await server.coordinator.repo.getMatchReplay(matchId);
    expect(result?.reason).toBe("concede");
    expect(commands.at(-1)?.inputPayload.payload.type).toBe("concede");
    const whole = commands.slice(0, -1).map((c) => c.inputPayload as AdvanceInput);
    expect(whole.slice(0, inputs.length)).toEqual(inputs);
    expect(whole.length).toBe(match!.commitVersion - 1);
    const replay = replayMatch(opening, whole);
    if (replay.status !== "insufficient_evidence") throw Error("Invalid replay");
    expect(replayMatch(opening, whole, replay.state).status).toBe("verified");
    const terminal = await a2.request("matches/" + matchId + "/view");
    expect(terminal).toMatchObject({
      result: result!.summary,
      envelope: { view: { window: "ended" }, prompt: null, legalActions: [] },
    });
    const received = once(a2.socket, "battle:result");
    a2.socket.emit("battle:join", { matchId });
    expect(await received).toEqual(result!.summary);
  } finally {
    await server.close();
    await db.close();
  }
});
it("quarantines an invalid persisted snapshot without assigning a loss", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url);
    const id = await pair(a, b);
    await server.db.db
      .update(matches)
      .set({ stateSnapshot: sql`'{}'::jsonb` })
      .where(eq(matches.id, id));
    await expect(server.coordinator.recoverMatch(id)).rejects.toThrow();
    const { match, result } = await server.coordinator.repo.getMatchReplay(id);
    expect(match?.status).toBe("paused_unresolved");
    expect(result).toBeUndefined();
  } finally {
    await server.close();
  }
});
it("commits timeout before emitting terminal result", async () => {
  const server = await createDojoServer({
    provider: await verificationProvider(),
    timerConfig: { initialTimerSec: 1, tickIntervalMs: 50 },
  });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url);
    const end = once(a.socket, "battle:result");
    const id = await pair(a, b);
    const summary = await end;
    const { match, result } = await server.coordinator.repo.getMatchReplay(id);
    expect(result).toMatchObject({ reason: "timeout", summary });
    expect(match?.status).toBe("ended");
    expect(Math.min(match!.timers.A, match!.timers.B)).toBe(0);
  } finally {
    await server.close();
  }
});
