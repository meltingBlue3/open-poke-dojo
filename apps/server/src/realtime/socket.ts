import { visibleFaces } from "../rooms/faces.js";
import { Server } from "socket.io";
import type { FastifyInstance } from "fastify";
import * as P from "@open-poke-dojo/protocol";
import { fail, type Identity, type Presence, type authService } from "../sessions/auth.js";
import type { Platform } from "../persistence/platform.js";
import type { Coordinator, Delivery } from "../rooms/coordinator.js";
import { Queue } from "../matchmaking/queue.js";
import type { Rooms } from "../matchmaking/rooms.js";
export const personal = (id: string) => "trainer:" + id;
const watch = (id: string) => "watch:" + id;
export function socketServer(
  app: FastifyInstance,
  allows: (origin: string | undefined) => boolean,
) {
  return new Server<
    P.ClientToServerEvents,
    P.ServerToClientEvents,
    Record<string, never>,
    Identity & { token: string; expiresAt: Date; watchingMatchId?: string }
  >(app.server, {
    cors: { origin: (origin, cb) => cb(null, allows(origin)), credentials: true },
    // Browsers do not enforce CORS on WebSocket upgrades.
    allowRequest: (req, cb) => cb(null, allows(req.headers.origin)),
  });
}
export type IO = ReturnType<typeof socketServer>;
export function delivery(io: IO, complete: (id: string) => void): Delivery {
  const all = (r: Parameters<Delivery["end"]>[0]) =>
    io.to([personal(r.seatATrainerId), personal(r.seatBTrainerId), watch(r.id)]);
  return {
    view: (r, s, v) => {
      // Two seats can belong to one account. Never broadcast either hand to
      // the shared personal room. Each client fetches its selected projection.
      if (r.mode === "solo_mirror" && s) {
        // All tabs receive the public result. A change notice would trigger a cold read.
        if (r.status === "ended") return;
        io.to(personal(r.seatATrainerId)).emit("battle:changed", { matchId: r.id, seat: s });
        return;
      }
      io.to(s ? personal(s === "A" ? r.seatATrainerId : r.seatBTrainerId) : watch(r.id)).emit(
        "battle:view",
        v,
        visibleFaces(r.openingSnapshot.faces, v.view),
      );
    },
    end: (r, v) => {
      all(r).emit("battle:result", v, visibleFaces(r.openingSnapshot.faces, v));
      for (const socket of io.sockets.sockets.values())
        if (socket.data.watchingMatchId === r.id) delete socket.data.watchingMatchId;
      io.in(watch(r.id)).socketsLeave(watch(r.id));
      complete(r.id);
    },
    pause: (r) =>
      all(r).emit("battle:error", {
        code: "unresolved_ruling",
        matchId: r.id,
        message: "Match paused",
      }),
  };
}
type RoomSnapshot = ReturnType<Rooms["getRoom"]>;
function bindFriendRoom(
  s: IO["sockets"]["sockets"] extends Map<string, infer Socket> ? Socket : never,
  user: Identity,
  rooms: Rooms,
  game: Coordinator,
  run: (fn: () => Promise<unknown>) => void,
  update: (room: RoomSnapshot) => void,
) {
  const id = user.trainerId;
  let joinTicket = 0;
  s.on("room:create", (raw) =>
    run(async () => {
      const { deckId, format, spectators } = P.FriendRoomCreateSchema.parse(raw);
      update(await rooms.create({ user, deckId }, format, spectators));
    }),
  );
  s.on("room:join", (raw) => {
    const ticket = ++joinTicket;
    run(async () => {
      const { roomCode, deckId } = P.FriendRoomJoinSchema.parse(raw);
      update(
        await rooms.join(roomCode, { user, deckId }, () => s.connected && ticket === joinTicket),
      );
    });
  });
  s.on("room:deck", (raw) =>
    run(async () => {
      const { roomCode, deckId } = P.FriendRoomJoinSchema.parse(raw);
      update(await rooms.changeDeck(roomCode, id, deckId, update));
    }),
  );
  s.on("room:leave", (raw) => {
    joinTicket++;
    run(async () => {
      const room = rooms.leave(P.FriendRoomLeaveSchema.parse(raw).roomCode, id);
      if (room) update(room);
    });
  });
  s.on("room:ready", (raw) =>
    run(async () => {
      const { roomCode, ready, deckId } = P.SeatReadySchema.parse(raw);
      const room = await rooms.setReady(roomCode, id, ready, update, deckId);
      update(room);
      if (room.matchId) await game.publish(room.matchId);
    }),
  );
}
export function bind(
  io: IO,
  auth: ReturnType<typeof authService>,
  presence: Presence,
  store: Platform,
  game: Coordinator,
  rooms: Rooms,
) {
  const queue = new Queue(store, game);
  io.use(async (s, next) => {
    try {
      const token =
        s.handshake.auth.token ?? s.handshake.headers.authorization?.replace(/^Bearer /i, "");
      if (typeof token !== "string") fail(401);
      const { userId, trainerId, nickname, guest, expiresAt } = await auth.resolve(token);
      s.data = { userId, trainerId, nickname, guest, expiresAt, token };
      next();
    } catch {
      next(Error("Unauthorized"));
    }
  });
  io.on("connection", (s) => {
    const user = s.data,
      { trainerId: id, userId } = user;
    void s.join(personal(id));
    presence.connect(id, s.id);
    function notify() {
      void Promise.all([store.friends(id), store.friend(id)])
        .then(([friends, me]) => {
          for (const f of friends) io.to(personal(f.trainerId)).emit("friend:update", me);
        })
        .catch(() => {});
    }
    notify();
    let timeout: NodeJS.Timeout;
    function schedule() {
      const remaining = s.data.expiresAt.getTime() - Date.now();
      if (remaining <= 0) {
        s.disconnect(false);
        return;
      }
      timeout = setTimeout(schedule, Math.min(remaining, 2147483647));
    }
    s.on("disconnect", () => {
      clearTimeout(timeout);
      presence.disconnect(id, s.id);
      queue.leave(userId, s.id);
      if (!presence.has(id)) for (const room of rooms.disconnect(id)) update(room);
      notify();
    });
    schedule();
    const run = (fn: () => Promise<unknown>) => {
      void (async () => {
        let identity;
        try {
          identity = await auth.resolve(s.data.token);
        } catch {
          s.disconnect(false);
          return;
        }
        if (
          !s.connected ||
          identity.userId !== userId ||
          s.data.expiresAt.getTime() <= Date.now() ||
          identity.expiresAt.getTime() <= Date.now()
        ) {
          s.disconnect(false);
          return;
        }
        await fn();
      })().catch(() => s.emit("battle:error", { code: "rejected", message: "Request refused" }));
    };
    const update = (room: ReturnType<Rooms["getRoom"]>) => {
      for (const viewer of [room.host, room.guest]) {
        if (viewer)
          io.to(personal(viewer)).emit("room:update", rooms.getRoom(room.roomCode, viewer));
      }
    };
    s.on("queue:join", (raw) =>
      run(async () => {
        const { deckId, format } = P.QueueJoinSchema.parse(raw);
        const pair = await queue.join(
          { user, deckId, socket: s.id, alive: () => s.connected },
          format,
        );
        if (!s.connected) queue.leave(userId, s.id);
        if (pair?.connected) {
          const { a, b, matchId } = pair;
          io.to(personal(a)).emit("queue:matched", { matchId, format, opponent: b });
          io.to(personal(b)).emit("queue:matched", { matchId, format, opponent: a });
          await game.publish(matchId);
        }
      }),
    );
    s.on("queue:leave", () => run(async () => queue.leave(userId, s.id)));
    bindFriendRoom(s, user, rooms, game, run, update);
    let generation = 0;
    async function leave() {
      const prior = s.data.watchingMatchId;
      delete s.data.watchingMatchId;
      if (prior) await s.leave(watch(prior));
    }
    s.on("spectate:leave", (raw) =>
      run(async () => {
        const { matchId, roomCode } = P.SpectateLeaveSchema.parse(raw);
        if (matchId && matchId !== s.data.watchingMatchId) return;
        if (roomCode && (await game.repo.activeRoom(roomCode))?.id !== s.data.watchingMatchId)
          return;
        generation++;
        await leave();
      }),
    );
    s.on("spectate:join", (raw) =>
      run(async () => {
        const ticket = ++generation;
        const row = await game.repo.activeRoom(P.SpectateJoinSchema.parse(raw).roomCode);
        if (!row?.allowSpectators || row.seatAUserId === userId || row.seatBUserId === userId)
          fail(403);
        if (ticket !== generation) return;
        await leave();
        const { envelope, matchMeta, faces } = await game.view(row.id, userId, true);
        if (ticket !== generation || !s.connected || matchMeta.status !== "active") return;
        s.data.watchingMatchId = row.id;
        await s.join(watch(row.id));
        s.emit("battle:view", envelope, faces);
      }),
    );
    s.on("battle:join", (raw) =>
      run(async () => {
        const { matchId } = P.BattleJoinSchema.parse(raw);
        await game.authorize(matchId, userId);
        const { envelope, result, faces } = await game.view(matchId, userId);
        s.emit("battle:view", envelope, faces);
        if (result) s.emit("battle:result", result, visibleFaces(faces, result));
      }),
    );
    s.on("battle:concede", (raw) =>
      run(async () => {
        const { matchId } = P.BattleConcedeSchema.parse(raw);
        await game.concede(matchId, (await game.authorize(matchId, userId))!);
      }),
    );
    s.on("battle:command", (raw, ack) =>
      run(async () => {
        const command = P.ClientCommandEnvelopeSchema.parse(raw),
          { matchId, commandId } = command;
        const seat = await game.authorize(matchId, userId);
        const reply = await game
          .submitCommand(matchId, seat!, command)
          .catch(() => P.BattleAckSchema.parse({ matchId, commandId, status: "rejected" }));
        s.emit("battle:ack", reply);
        if (typeof ack === "function") ack(reply);
      }),
    );
    s.on("friend:request", (raw) =>
      run(async () => {
        const { to } = P.FriendRequestSchema.parse(raw);
        io.to(personal(to)).emit("friend:request", await store.send(id, to));
      }),
    );
    s.on("duel:invite", (raw) =>
      run(async () => {
        const invite = P.DuelInviteSchema.parse(raw),
          room = rooms.getRoom(invite.roomCode);
        if (room.host !== id || room.format !== invite.format || room.guest) fail();
        await store.checkFriend(id, invite.to);
        io.to(personal(invite.to)).emit("duel:invite", { ...invite, from: id, status: "pending" });
      }),
    );
    s.on("deck:share", (raw) =>
      run(async () => {
        const share = P.DeckShareSchema.parse(raw);
        await store.checkFriend(id, share.to);
        store.validate({
          cards: store.importCards(share.code, share.format),
          format: share.format,
        });
        io.to(personal(share.to)).emit("deck:share", { ...share, from: id });
      }),
    );
  });
}
