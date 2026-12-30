import { verificationProvider } from "../src/content.js";
import { io, type Socket } from "socket.io-client";
import { it, expect, vi } from "vitest";
import { eq, sessions, createDatabase, matchCommands } from "@open-poke-dojo/database";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { createDojoServer, type DojoServer } from "../src/app.js";
import { authService, Presence } from "../src/sessions/auth.js";
import { platform } from "../src/persistence/platform.js";
import { Queue } from "../src/matchmaking/queue.js";
import { player, once, command, submit, seedDeck, pair, type Player } from "./helpers.js";

async function fixture(server: DojoServer) {
  const url = await server.listen(0),
    a = await player(server, url),
    b = await player(server, url),
    c = await player(server, url);
  const deckIds = new Map<Player, string>([
    [a, (await seedDeck(a)).id],
    [b, (await seedDeck(b)).id],
    [c, (await seedDeck(c)).id],
  ]);
  const auth = authService(server.db),
    store = platform(server.db, new Presence(), server.provider);
  async function member(p: Player) {
    return store.playable(await auth.resolve(p.token), deckIds.get(p)!, "standard");
  }
  return { a, b, c, deckIds, member, store };
}

it("keeps sealed submissions silent and recovers a lost response after a private search commits", async () => {
  let lose = false;
  const server = await createDojoServer({
    provider: await verificationProvider(),
    afterCommitHook() {
      if (lose) {
        lose = false;
        throw Error("response lost");
      }
    },
  });
  try {
    const { a, b, c, member } = await fixture(server);
    const matchId = await server.coordinator.start(await member(a), await member(b), {
      mode: "friend_room",
      roomCode: "123-456",
      seed: 15,
    });
    await server.coordinator.publish(matchId);
    const watching = once(c.socket, "battle:view");
    c.socket.emit("spectate:join", { roomCode: "123-456" });
    await watching;
    expect((await submit(a, command(await a.view(matchId)))).status).toBe("accepted");
    const original = await b.view(matchId);
    expect(original.prompt?.kind).toBe("placement");
    const packets: string[] = [];
    for (const s of server.io.sockets.sockets.values())
      if (s.id !== a.socket.id)
        s.onAnyOutgoing((event) => {
          if (event === "battle:view") packets.push(s.id);
        });
    expect((await submit(a, command(await a.view(matchId)))).status).toBe("accepted");
    expect(await b.view(matchId)).toEqual(original);
    expect(packets).toEqual([]);
    expect((await submit(b, command(original))).status).toBe("accepted");
    const start = await a.view(matchId);
    const card = start.view.players.A.hand!.find((c) => c.print === "cn:32007")!;
    await submit(a, {
      matchId,
      commandId: "search",
      actionToken: start.actionToken!,
      payload: { type: "action", action: { kind: "trainer", cards: [card.ref] } },
    });
    const search = await a.view(matchId);
    expect(search.prompt?.candidates?.length).toBeGreaterThan(0);
    const answer = command(search);
    lose = true;
    expect((await submit(a, answer)).status).toBe("rejected");
    const pushed = once<BattleViewEnvelope>(a.socket, "battle:view");
    expect((await submit(a, answer)).status).toBe("idempotent_replay");
    const current = await pushed;
    expect(current.prompt?.candidates).toBeUndefined();
    expect(current.view).toEqual((await a.view(matchId)).view);
    expect(JSON.stringify(current)).not.toContain("searchRef");
  } finally {
    await server.close();
  }
});
it("does not claim a writer lease on a second coordinator read and disconnects expired sessions", async () => {
  const db = await createDatabase(),
    one = await createDojoServer({ provider: await verificationProvider(), db }),
    two = await createDojoServer({ provider: await verificationProvider(), db });
  try {
    const { a, b, c, member } = await fixture(one);
    const id = await one.coordinator.start(await member(a), await member(b), {
      mode: "online_matchmaking",
      seed: 15,
    });
    const repo = one.coordinator.repo;
    const before = await repo.getMatchRecord(id);
    await two.coordinator.view(id, (await member(c)).user.userId, true);
    expect((await repo.getMatchRecord(id))!.writerLease).toBe(before!.writerLease);
    expect((await submit(a, command(await a.view(id)))).status).toBe("accepted");
    const pending = command(await b.view(id));
    await db.db
      .update(sessions)
      .set({ expiresAt: new Date(0) })
      .where(eq(sessions.token, b.token));
    const disconnected = once(b.socket, "disconnect");
    b.socket.emit("battle:command", pending);
    await disconnected;
    expect((await repo.getMatchRecord(id))!.commitVersion).toBe(1);
    await db.db
      .update(matchCommands)
      .set({ normalizedIntent: "corrupt" })
      .where(eq(matchCommands.matchId, id));
    await expect(one.coordinator.recoverMatch(id)).rejects.toThrow();
    expect((await repo.getMatchRecord(id))!.status).toBe("paused_unresolved");
    expect((await a.request("matches/active")).matches[0].status).toBe("paused_unresolved");
  } finally {
    await two.close();
    await one.close();
    await db.close();
  }
});
it("restarts clocks on boot before any incoming request", async () => {
  const db = await createDatabase(),
    options = { db, timerConfig: { initialTimerSec: 2, tickIntervalMs: 50 } };
  let server = await createDojoServer({ ...options, provider: await verificationProvider() });
  try {
    const { a, b } = await fixture(server);
    const id = await pair(a, b);
    await server.close();
    server = await createDojoServer({ ...options, provider: await verificationProvider() });
    await vi.waitFor(
      async () =>
        expect((await server.coordinator.repo.getMatchReplay(id)).result?.reason).toBe("timeout"),
      { timeout: 5000, interval: 200 },
    );
  } finally {
    await server.close();
    await db.close();
  }
});
it("invalidates pending joins and reserves a participant only once", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const { a, b, c, deckIds, member, store } = await fixture(server);
    const queue = new Queue(store, server.coordinator);
    async function entry(p: Player) {
      return {
        user: (await member(p)).user,
        socket: p.socket.id!,
        deckId: deckIds.get(p)!,
        alive: () => p.socket.connected,
      };
    }
    const A = await entry(a),
      B = await entry(b),
      C = await entry(c);
    await queue.join(A, "standard");
    const gate = Promise.withResolvers<void>(),
      started = Promise.withResolvers<void>();
    const original = store.playable;
    vi.spyOn(store, "playable").mockImplementationOnce(async (...args) => {
      started.resolve();
      await gate.promise;
      return original(...args);
    });
    const pending = queue.join(B, "standard");
    await started.promise;
    queue.leave(B.user.userId);
    gate.resolve();
    expect(await pending).toBeUndefined();
    expect(await server.coordinator.repo.listAllActiveMatches()).toHaveLength(0);
    await Promise.allSettled([
      queue.join(B, "standard"),
      queue.join(B, "standard"),
      queue.join(C, "standard"),
    ]);
    expect(await server.coordinator.repo.listAllActiveMatches()).toHaveLength(1);
    expect(await server.coordinator.repo.listActiveMatchesForUser(B.user.userId)).toHaveLength(1);
    await expect(queue.join(B, "standard")).rejects.toThrow();
  } finally {
    await server.close();
  }
});
it("permits authenticated PATCH and DELETE preflight", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    for (const [url, method] of [
      ["/api/profile", "PATCH"],
      ["/api/decks/1", "DELETE"],
    ] as const) {
      const res = await server.app.inject({
        method: "OPTIONS",
        url,
        headers: {
          origin: "http://localhost:5173",
          "access-control-request-method": method,
          "access-control-request-headers": "Authorization,Idempotency-Key",
        },
      });
      expect(res.statusCode).toBe(204);
      expect(res.headers["access-control-allow-methods"]).toContain(method);
    }
  } finally {
    await server.close();
  }
});

it("allows automatic transport reconnection and restores spectator access from PostgreSQL", async () => {
  const db = await createDatabase();
  let server = await createDojoServer({ provider: await verificationProvider(), db });
  let watcher: Socket | undefined;
  try {
    const { a, b, c, member } = await fixture(server);
    const matchId = await server.coordinator.start(await member(a), await member(b), {
      mode: "friend_room",
      roomCode: "321-654",
      seed: 15,
    });
    const port = (server.app.server.address() as { port: number }).port;
    watcher = io("http://127.0.0.1:" + port, {
      transports: ["websocket"],
      auth: { token: c.token },
      reconnectionDelay: 50,
      reconnectionDelayMax: 100,
    });
    await once(watcher, "connect");
    const reconnect = once(watcher, "connect");
    await server.close();
    server = await createDojoServer({ provider: await verificationProvider(), db });
    await server.listen(port);
    await reconnect;
    const roomCode = "321-654";
    const first = once(watcher, "battle:view");
    watcher.emit("spectate:join", { roomCode });
    expect(await first).toMatchObject({ matchId, observerRole: { role: "spectator" } });
    watcher.emit("spectate:leave", { matchId });
    await vi.waitFor(() =>
      expect(server.io.sockets.adapter.rooms.has("watch:" + matchId)).toBe(false),
    );
    const second = once(watcher, "battle:view");
    watcher.emit("spectate:join", { roomCode });
    await second;
    const end = once(watcher, "battle:result");
    await server.coordinator.concede(matchId, "A");
    await end;
    expect(server.io.sockets.adapter.rooms.has("watch:" + matchId)).toBe(false);
  } finally {
    watcher?.close();
    await server.close();
    await db.close();
  }
});
