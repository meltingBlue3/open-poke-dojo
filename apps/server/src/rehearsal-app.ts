import Fastify, { type FastifyRequest } from "fastify";
import { z } from "zod";
import { sql, type DojoDatabase, type Registry } from "@open-poke-dojo/database";
import * as P from "@open-poke-dojo/protocol";
import { authService, fail } from "./sessions/auth.js";
import { rehearsalDecks } from "./content/decks.js";
import { mirrorNotifications } from "./realtime/rehearsal.js";
import { mirrorRoutes } from "./http/rehearsal.js";

// Explicit, pre-provisioned rehearsal database only. No migrations, signing
// keys, verification accounts or authority to activate a channel here.
export async function createRehearsalServer(database: DojoDatabase, registry: Registry) {
  if (
    registry.realm !== "rehearsal" ||
    !(
      await database.db.execute(sql`
    select 1 from content_registry where registry_id=${registry.registryId} and realm='rehearsal'`)
    ).rows.length
  )
    throw Error("REHEARSAL_REQUIRED");
  const app = Fastify({ bodyLimit: 32768 });
  const auth = authService(database);
  const store = rehearsalDecks(database, registry);
  const { game, io } = mirrorNotifications(app, database, registry, auth);
  try {
    await game.recoverAllActive();
  } catch (error) {
    await game.close();
    await io.close();
    await app.close();
    throw error;
  }
  const id = (r: FastifyRequest) => z.strictObject({ id: z.string().uuid() }).parse(r.params).id;
  const me = (r: FastifyRequest) =>
    auth.resolve(/^Bearer (.+)$/i.exec(r.headers.authorization ?? "")?.[1]);
  app.addHook("onRequest", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (req.headers["x-opd-protocol"] !== "2") fail(426);
  });
  app.setErrorHandler((error, _, reply) => {
    const code = error instanceof Error ? error.message : "";
    if (code === "START_UNCONFIRMED") return reply.code(503).send({ error: code });
    if (
      [
        "START_STALE",
        "PAIR_UNAVAILABLE",
        "START_CONFLICT",
        "START_CANCELLED",
        "INVALID_START",
      ].includes(code)
    )
      return reply.code(409).send({ error: "MATCH_UNAVAILABLE" });
    if (
      [
        "NO_APPROVED_CONTENT",
        "CONTENT_INCOMPATIBLE",
        "RELEASE_INTEGRITY",
        "REGISTRY_UNAVAILABLE",
      ].includes(code)
    )
      return reply.code(409).send({ error: "CATALOG_CLOSED" });
    if (code === "INVALID_SHARE") return reply.code(400).send({ error: code });
    if (code === "CATALOG_CLOSED" || code === "DECK_CHANGED")
      return reply.code(409).send({ error: code });
    if (["CATALOG_CHANGED", "SELECTION_STALE", "OUTSIDE_EFFECTIVE_INTERVAL"].includes(code))
      return reply.code(409).send({ error: "CATALOG_CHANGED" });
    const status =
      error instanceof z.ZodError ? 400 : ((error as { statusCode?: number }).statusCode ?? 500);
    reply.code(status).send({ error: "REQUEST_REFUSED" });
  });
  app.setNotFoundHandler((_, reply) => reply.code(404).send({ error: "REQUEST_REFUSED" }));
  app.post("/api/v2/guest", async (r, reply) => {
    P.GuestRequestSchema.parse(r.body);
    reply.code(201);
    const { token, profile } = await auth.register();
    return { token, trainerId: profile!.trainerId };
  });
  app.get("/api/v2/catalog", async (r) => {
    await me(r);
    P.CatalogQuerySchema.parse(r.query);
    return (await store.current()).catalog;
  });
  const base = "/api/v2/decks";
  app.post(base + "/import", async (r) => {
    await me(r);
    const { ref, code } = P.ImportDeckV2Schema.parse(r.body);
    return store.importShare(ref, code);
  });
  app.get(base, async (r) => store.list((await me(r)).userId));
  app.post(base + "/validate", async (r) => {
    await me(r);
    const { cards, ...ref } = P.DeckShareV2Schema.parse(r.body);
    return (await store.current(ref)).check(cards);
  });
  app.post(base, async (r, reply) => {
    const user = await me(r);
    reply.code(201);
    return store.save(user, P.SaveDeckV2Schema.parse(r.body));
  });
  app.put(base + "/:id", async (r) => {
    const user = await me(r);
    const { expectedDeckRevision, ...draft } = P.UpdateDeckV2Schema.parse(r.body);
    return store.save(user, draft, { id: id(r), revision: expectedDeckRevision });
  });
  app.delete(base + "/:id", async (r) => {
    const user = await me(r);
    return store.remove(
      user.userId,
      id(r),
      P.DeleteDeckV2Schema.parse(r.body).expectedDeckRevision,
    );
  });
  mirrorRoutes(app, game, me, id);
  return {
    app,
    listen: (port: number) => app.listen({ port, host: "127.0.0.1" }),
    async close() {
      await io.close();
      await app.close();
      await game.close();
    },
  };
}
