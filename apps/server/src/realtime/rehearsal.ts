import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";
import type { DojoDatabase, Registry } from "@open-poke-dojo/database";
import { MirrorSubscriptionSchema } from "@open-poke-dojo/protocol";
import type { authService } from "../sessions/auth.js";
import { createRehearsalCoordinator } from "../content/coordinator.js";

// A connection represents exactly one observation, even when both seats
// belong to the same trainer. Only a change to that projection invalidates
// it. Renew authorization before notifying, and fetch the view over HTTP.
export function mirrorNotifications(
  app: FastifyInstance,
  database: DojoDatabase,
  registry: Registry,
  auth: ReturnType<typeof authService>,
) {
  const io = new Server<
    Record<string, never>,
    { "battle:changed": () => void },
    Record<string, never>,
    { room: string; token: string }
  >(app.server);
  const game = createRehearsalCoordinator(database, registry, {
    requireCatalog: true,
    view: (id, seat) => {
      const room = id + ":" + (seat ?? "spectator");
      for (const key of io.sockets.adapter.rooms.get(room) ?? []) {
        const socket = io.sockets.sockets.get(key);
        if (socket)
          void auth.resolve(socket.data.token).then(
            () => socket.emit("battle:changed"),
            () => socket.disconnect(true),
          );
      }
    },
  });
  io.use(async (socket, next) => {
    try {
      const { token, matchId, as } = MirrorSubscriptionSchema.parse(socket.handshake.auth);
      const { userId } = await auth.resolve(token);
      const observation =
        as === "spectator"
          ? await game.spectate(matchId, userId)
          : await game.view(matchId, userId, as);
      if (!observation.catalog) throw Error();
      socket.data = { room: matchId + ":" + as, token };
      next();
    } catch {
      next(Error("Unauthorized"));
    }
  });
  io.on("connection", (socket) => void socket.join(socket.data.room));
  return { io, game };
}
