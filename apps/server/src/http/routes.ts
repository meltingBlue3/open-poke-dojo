import { verify } from "../rooms/recovery.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import * as P from "@open-poke-dojo/protocol";
import { visibleFaces } from "../rooms/faces.js";
import { fail, type authService } from "../sessions/auth.js";
import type { Platform } from "../persistence/platform.js";
import { personal, type IO } from "../realtime/socket.js";
import type { Rooms } from "../matchmaking/rooms.js";
import type { Coordinator } from "../rooms/coordinator.js";
import { meta, timeline } from "../rooms/summary.js";
const seatQuery = z.strictObject({ as: z.enum(["A", "B"]).optional() });
export function routes(
  app: FastifyInstance,
  driver: string,
  auth: ReturnType<typeof authService>,
  store: Platform,
  io: IO,
  game: Coordinator,
  rooms: Rooms,
) {
  const me = (r: FastifyRequest) =>
    auth.resolve(/^Bearer (.+)$/i.exec(r.headers.authorization ?? "")?.[1]);
  const param = (r: FastifyRequest, key = "id") =>
    P.Id.parse((r.params as Record<string, string>)[key]);
  const target = z.strictObject({ toTrainerId: P.TrainerIdSchema });
  const profilePatch = P.TrainerProfileSchema.omit({
    trainerId: true,
    guest: true,
    onboarded: true,
  }).partial();
  app.setErrorHandler((err, _, reply) => {
    const status =
      err instanceof Error && ["DECK_CHANGED", "START_CONFLICT"].includes(err.message)
        ? 409
        : err instanceof z.ZodError
          ? 400
          : ((err as { statusCode?: number }).statusCode ?? 500);
    reply.code(status).send({ error: status === 401 ? "Unauthorized" : "Request refused" });
  });
  app.get("/api/catalog", async () => store.catalog);
  app.get("/api/health", async () => ({ ok: true, driver }));
  app.post("/api/auth/register", async (r, res) => {
    res.code(201);
    return auth.register(P.RegisterRequestSchema.parse(r.body));
  });
  app.post("/api/auth/login", async (r) => auth.login(P.LoginRequestSchema.parse(r.body)));
  app.post("/api/auth/guest", async (r, res) => {
    P.GuestRequestSchema.parse(r.body ?? {});
    res.code(201);
    return auth.register();
  });
  app.get("/api/auth/me", async (r) => ({ profile: (await me(r)).profile }));
  app.post("/api/onboarding/step1", async (r) =>
    store.update(await me(r), P.OnboardingStep1RequestSchema.parse(r.body)),
  );
  app.post("/api/onboarding/step2", async (r) => {
    const user = await me(r);
    const { deckId } = P.OnboardingStep2RequestSchema.parse(r.body);
    if (!deckId && store.catalog.presets.length) fail();
    return store.update(user, { ...(deckId ? { defaultDeckId: deckId } : {}), onboarded: true });
  });
  app.patch("/api/profile", async (r) =>
    store.update(
      await me(r),
      profilePatch.parse(r.body) as Partial<Omit<P.TrainerProfile, "onboarded">>,
    ),
  );
  app.post("/api/decks/presets", async (r) => store.restorePresets(await me(r)));
  app.get("/api/decks", async (r) => store.list((await me(r)).userId));
  app.post("/api/decks", async (r, res) => {
    res.code(201);
    return store.save(await me(r), P.CreateDeckRequestSchema.parse(r.body));
  });
  app.patch("/api/decks/:id", async (r) => {
    const u = await me(r),
      id = param(r),
      { cards, format, name } = await store.deck(u.userId, id);
    const { expectedRevision, ...patch } = P.UpdateDeckRequestSchema.omit({ id: true }).parse(
      r.body,
    );
    return store.save(u, P.CreateDeckRequestSchema.parse({ cards, format, name, ...patch }), {
      id,
      expectedRevision,
    });
  });
  app.delete("/api/decks/:id", async (r) => store.remove((await me(r)).userId, param(r)));
  app.post("/api/decks/validate", async (r) => {
    await me(r);
    return store.validate(P.ValidateDeckRequestSchema.parse(r.body));
  });
  app.post("/api/decks/import", async (r) => {
    await me(r);
    const { code, format } = P.ImportDeckRequestSchema.parse(r.body);
    return P.ImportDeckResponseSchema.parse({ format, cards: store.importCards(code, format) });
  });
  app.get("/api/friends", async (r) => {
    const { trainerId: id } = await me(r);
    return { friends: await store.friends(id), requests: await store.requests(id) };
  });
  app.get("/api/friends/search", async (r) => {
    await me(r);
    return store.friend(P.TrainerIdSchema.parse((r.query as { trainerId: string }).trainerId));
  });
  app.post("/api/friends/request", async (r, res) => {
    const request = await store.send((await me(r)).trainerId, target.parse(r.body).toTrainerId);
    io.to(personal(request.to)).emit("friend:request", request);
    res.code(201);
    return request;
  });
  app.post("/api/friends/requests/:id/respond", async (r) => {
    const request = await store.respond(
      (await me(r)).trainerId,
      param(r),
      z.strictObject({ accept: z.boolean() }).parse(r.body).accept,
    );
    if (request.status === "declined") return { request };
    const friend = await store.friend(request.from);
    io.to(personal(request.to)).emit("friend:update", friend);
    io.to(personal(request.from)).emit("friend:update", await store.friend(request.to));
    return { request, friend };
  });
  app.post("/api/friends/share-deck", async (r) => {
    const { toTrainerId, deckId } = target.extend({ deckId: P.Id }).parse(r.body);
    const share = await store.share(await me(r), toTrainerId, deckId);
    io.to(personal(share.to)).emit("deck:share", share);
    return share;
  });
  app.post("/api/matches/mirror", async (r, res) => {
    const user = await me(r);
    const input = P.MirrorRequestSchema.parse(r.body);
    const { A, B, requestId, format, spectators } = input;
    let matchId = await game.findCreation("solo_mirror", user.userId, requestId, input);
    if (!matchId) {
      if (
        input.catalogNamespace !== store.catalog.catalogNamespace ||
        input.contentVersion !== store.catalog.contentVersion
      )
        fail(409);
      const a = await store.playable(user, A.deckId, format, A.revision);
      const b = await store.playable(user, B.deckId, format, B.revision);
      matchId = await game.start(a, b, {
        mode: "solo_mirror",
        creationKey: requestId,
        intent: input,
        spectators,
      });
    }
    res.code(201);
    return { matchId, ...(await game.view(matchId, user.userId)) };
  });
  app.post("/api/matches/ai", async (r, res) => {
    const user = await me(r);
    const { deckId, format, opponentDeckId, aiDifficulty, requestId } = P.QueueJoinSchema.extend({
      opponentDeckId: P.Id.optional(),
      aiDifficulty: z.enum(["beginner", "tactical"]).default("tactical"),
      requestId: P.Id.max(200).optional(),
    }).parse(r.body);
    if (
      requestId &&
      r.headers["idempotency-key"] !== undefined &&
      requestId !== r.headers["idempotency-key"]
    )
      fail(400);
    const key = P.Id.max(200)
      .optional()
      .parse(r.headers["idempotency-key"] ?? requestId);
    const intent = { deckId, format, opponentDeckId, aiDifficulty };
    const previous = key && (await game.findCreation("ai_practice", user.userId, key, intent));
    if (previous) {
      res.code(201);
      return { matchId: previous, ...(await game.view(previous, user.userId)) };
    }
    const player = await store.playable(user, deckId, format);
    const opponent = opponentDeckId
      ? (await store.playable(user, opponentDeckId, format)).deck
      : player.deck;
    const matchId = await game.start(player, null, {
      mode: "ai_practice",
      intent,
      difficulty: aiDifficulty,
      opponent,
      ...(key ? { creationKey: key } : {}),
    });
    res.code(201);
    return { matchId, ...(await game.view(matchId, user.userId)) };
  });
  app.get("/api/matches/active", async (r) => {
    const { userId } = await me(r);
    return {
      matches: (await game.repo.listActiveMatchesForUser(userId)).map((row) => meta(row, userId)),
    };
  });
  app.get("/api/matches/history", async (r) => {
    const { userId } = await me(r);
    return {
      history: (await game.repo.listMatchHistoryForUser(userId)).map(({ match, result }) => ({
        ...meta(match, userId),
        result: result.summary,
        reason: result.reason,
      })),
    };
  });
  const match = "/api/matches/:matchId";
  app.get(match + "/view", async (r) =>
    game.view(param(r, "matchId"), (await me(r)).userId, false, seatQuery.parse(r.query).as),
  );
  app.post(match + "/commands", async (r) => {
    const id = param(r, "matchId"),
      seat = await game.authorize(id, (await me(r)).userId, false, seatQuery.parse(r.query).as);
    return game.submitCommand(id, seat!, r.body);
  });
  app.post(match + "/concede", async (r) => {
    const id = param(r, "matchId"),
      seat = await game.authorize(id, (await me(r)).userId, false, seatQuery.parse(r.query).as);
    return { result: await game.concede(id, seat!) };
  });
  app.get(match + "/replay", async (r) => {
    const id = param(r, "matchId"),
      { userId } = await me(r);
    await game.authorize(id, userId, true);
    const evidence = await game.repo.getMatchReplay(id);
    const { match: row, result, presentationEvents } = evidence;
    if (!row || !result) fail(404);
    try {
      verify(row, evidence);
    } catch {
      fail(409);
    }
    return {
      matchMeta: { ...meta(row, userId), reason: result.reason },
      result: P.MatchResultSummarySchema.parse(result.summary),
      ...(row.contentVersion !== store.catalog.contentVersion
        ? { faces: visibleFaces(row, result.summary) }
        : {}),
      timeline: timeline(presentationEvents),
      events: presentationEvents.map((e) => e.event),
    };
  });
  app.get("/api/rooms/:roomCode", async (r) => {
    await me(r);
    return rooms.getRoom(param(r, "roomCode"));
  });
}
