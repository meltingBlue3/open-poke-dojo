import { createBrowseCatalog, parseBrowseIndex } from "./catalog/browse.js";
import type { FastifyInstance } from "fastify";
import { httpServer, runtimePolicy } from "./http/runtime.js";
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
/** A failed startup and shutdown must release every resource already acquired. */
function cleanupStack() {
  const actions: Array<() => unknown> = [];
  let closing: Promise<void> | undefined;
  return {
    add(action: () => unknown) {
      actions.push(action);
    },
    close() {
      return (closing ??= (async () => {
        const errors: unknown[] = [];
        for (const action of actions.reverse()) {
          try {
            await action();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length) throw errors[0];
      })());
    },
  };
}
export async function createDojoServer(options: DojoServerOptions = {}): Promise<DojoServer> {
  const { provider } = options;
  if (!provider) throw Error("CONTENT_REQUIRED");
  // Transferring a file-backed provider transfers its database handle to the server.
  const cleanup = cleanupStack();
  if ("indexed" in provider) cleanup.add(() => provider.close());
  try {
    const browse = createBrowseCatalog(
      provider,
      options.browseIndex === undefined ? undefined : parseBrowseIndex(options.browseIndex),
    );
    // The coordinator lives for the life of the server; do not retain the raw index bytes with its options.
    const { db: injectedDb, provider: _selected, browseIndex: _consumed, ...runtime } = options;
    const policy = runtimePolicy(process.env);
    const db = injectedDb ?? (await createDatabase(runtime));
    if (!injectedDb) cleanup.add(() => db.close());
    await db.ensureSchema();
    const app = httpServer(policy.production);
    cleanup.add(() => app.close());
    await app.register(cors, {
      origin: (origin, cb) => cb(null, policy.allows(origin)),
      credentials: true,
      methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "If-None-Match"],
      exposedHeaders: ["ETag"],
    });
    const io = socketServer(app, policy.allows);
    cleanup.add(() => io.close());
    const presence = new Presence(),
      store = platform(db, presence, provider),
      auth = authService(db);
    const game = coordinator(
        db,
        runtime,
        delivery(io, (id) => rooms.complete(id)),
        provider,
      ),
      rooms = new Rooms(store, game);
    cleanup.add(() => game.close());
    await game.recoverAllActive();
    bind(io, auth, presence, store, game, rooms);
    routes(app, db, auth, store, io, game, rooms, browse);
    return {
      provider,
      app,
      io,
      db,
      coordinator: game,
      listen: (port: number, host = "127.0.0.1") => app.listen({ port, host }),
      close: cleanup.close,
    };
  } catch (error) {
    // Keep the startup error (the public entry point redacts it in production).
    await cleanup.close().catch(() => undefined);
    throw error;
  }
}
