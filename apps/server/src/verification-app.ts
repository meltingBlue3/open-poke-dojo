import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { PRESET_DECKS } from "@open-poke-dojo/cards/verification";
import { createDatabase, type DatabaseOptions, type DojoDatabase } from "@open-poke-dojo/database";
import { authService, Presence } from "./sessions/auth.js";
import { platform } from "./persistence/platform.js";
import { Rooms } from "./matchmaking/rooms.js";
import { coordinator, type Options } from "./rooms/coordinator.js";
import { bind, socketServer, delivery } from "./realtime/socket.js";
import { routes } from "./http/routes.js";
export interface DojoServerOptions extends Options, DatabaseOptions {
  db?: DojoDatabase;
}
export interface DojoServer {
  app: FastifyInstance;
  io: ReturnType<typeof socketServer>;
  db: DojoDatabase;
  coordinator: ReturnType<typeof coordinator>;
  listen(port: number, host?: string): Promise<string>;
  close(): Promise<void>;
}
export async function createVerificationServer(options: DojoServerOptions): Promise<DojoServer> {
  const db = options.db ?? (await createDatabase(options));
  await db.ensureSchema();
  const app = Fastify();
  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
  });
  const io = socketServer(app),
    presence = new Presence(),
    store = platform(db, presence),
    auth = authService(db, PRESET_DECKS);
  const game = coordinator(
      db,
      options,
      delivery(io, (id) => rooms.complete(id)),
    ),
    rooms = new Rooms(store, game);
  await game.recoverAllActive();
  bind(io, auth, presence, store, game, rooms);
  routes(app, db.driver, auth, store, io, game, rooms);
  return {
    app,
    io,
    db,
    coordinator: game,
    listen: (port: number, host = "127.0.0.1") => app.listen({ port, host }),
    async close() {
      await game.close();
      await io.close();
      await app.close();
      if (!options.db) await db.close();
    },
  };
}
