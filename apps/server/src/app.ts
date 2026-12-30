import { createBrowseCatalog, parseBrowseIndex } from "./catalog/browse.js";
import type { FastifyInstance } from "fastify";
import { httpServer, runtimePolicy } from "./http/runtime.js";
import { createRateLimiter, type RateLimitOptions } from "./http/rate-limit.js";
import cors from "@fastify/cors";
import type { ContentProvider } from "./content.js";
import { createDatabase, type DatabaseOptions, type DojoDatabase } from "@open-poke-dojo/database";
import { authService, Presence } from "./sessions/auth.js";
import { platform } from "./persistence/platform.js";
import { Rooms } from "./matchmaking/rooms.js";
import { coordinator, type Options } from "./rooms/coordinator.js";
import { bind, socketServer, delivery } from "./realtime/socket.js";
import { routes } from "./http/routes.js";
export interface DojoServerOptions extends Options, DatabaseOptions {
  db?: DojoDatabase;
  provider?: ContentProvider;
  browseIndex?: Uint8Array;
  rateLimit?: RateLimitOptions | false;
}
export interface DojoServer {
  provider: ContentProvider;
  app: FastifyInstance;
  io: ReturnType<typeof socketServer>;
  db: DojoDatabase;
  coordinator: ReturnType<typeof coordinator>;
  listen(port: number, host?: string): Promise<string>;
  close(): Promise<void>;
}
export async function createDojoServer(options: DojoServerOptions = {}): Promise<DojoServer> {
  const { provider } = options;
  if (!provider) throw Error("CONTENT_REQUIRED");
  const browse = createBrowseCatalog(
    provider,
    options.browseIndex === undefined ? undefined : parseBrowseIndex(options.browseIndex),
  );
  // The coordinator lives for the life of the server; do not retain the raw index bytes with its options.
  const {
    db: injectedDb,
    provider: _selected,
    browseIndex: _consumed,
    rateLimit,
    ...runtime
  } = options;
  const policy = runtimePolicy(process.env);
  const limiter = createRateLimiter(policy.production, rateLimit);
  const db = injectedDb ?? (await createDatabase(runtime));
  await db.ensureSchema();
  const app = httpServer(policy.production);
  await app.register(cors, {
    origin: (origin, cb) => cb(null, policy.allows(origin)),
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "If-None-Match"],
    exposedHeaders: ["ETag"],
  });
  const io = socketServer(app, policy.allows),
    presence = new Presence(),
    store = platform(db, presence, provider),
    auth = authService(db);
  const game = coordinator(
      db,
      runtime,
      delivery(io, (id) => rooms.complete(id)),
      provider,
    ),
    rooms = new Rooms(store, game);
  await auth.purgeExpiredSessions();
  const sessionCleanup = setInterval(
    () => void auth.purgeExpiredSessions().catch(() => {}),
    3_600_000,
  );
  sessionCleanup.unref();
  await game.recoverAllActive();
  bind(io, auth, presence, store, game, rooms);
  routes(app, db, auth, store, io, game, rooms, browse, limiter);
  return {
    provider,
    app,
    io,
    db,
    coordinator: game,
    listen: (port: number, host = "127.0.0.1") => app.listen({ port, host }),
    async close() {
      clearInterval(sessionCleanup);
      await game.close();
      await io.close();
      await app.close();
      if (!injectedDb) await db.close();
    },
  };
}
