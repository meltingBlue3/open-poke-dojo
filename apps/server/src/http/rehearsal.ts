import type { FastifyInstance, FastifyRequest } from "fastify";
import * as P from "@open-poke-dojo/protocol";
import type { createRehearsalCoordinator } from "../content/coordinator.js";
import { fail } from "../sessions/failure.js";
import type { Identity } from "../sessions/auth.js";

type Game = ReturnType<typeof createRehearsalCoordinator>;
function page({
  catalog,
  matchMeta,
  envelope,
  result,
  eventTurns,
}: Awaited<ReturnType<Game["view"]>>) {
  if (!catalog) fail(404);
  return P.MirrorViewSchema.parse({
    catalog,
    status: matchMeta.status,
    envelope,
    result,
    eventTurns,
  });
}

export function mirrorRoutes(
  app: FastifyInstance,
  game: Game,
  me: (r: FastifyRequest) => Promise<Identity>,
  id: (r: FastifyRequest) => string,
) {
  const base = "/api/v2/matches";
  app.get(base, async (r) => {
    const rows = await game.list((await me(r)).userId);
    return P.MirrorMatchesSchema.parse(
      rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    );
  });
  app.post(base, async (r) => {
    const { userId } = await me(r);
    const { requestId, ref, A, B, spectators } = P.MirrorStartSchema.parse(r.body);
    if (r.headers["idempotency-key"] !== undefined && r.headers["idempotency-key"] !== requestId)
      fail(400);
    const seat = (d: typeof A) => ({ userId, deckId: d.deckId, revision: d.deckRevision });
    return page(
      await game.start(userId, {
        requestId,
        expectedCatalog: ref,
        A: seat(A),
        B: seat(B),
        mode: ref.mode,
        format: ref.format,
        spectators,
        roomCode: null,
        difficulty: null,
      }),
    );
  });
  const match = base + "/:id";
  app.get(match, async (r) => {
    const { userId } = await me(r);
    const { as } = P.MirrorViewQuerySchema.parse(r.query);
    return page(
      as === "spectator" ? await game.spectate(id(r), userId) : await game.view(id(r), userId, as),
    );
  });
  app.post(match + "/commands", async (r) => {
    const { userId } = await me(r);
    const { seat, command } = P.MirrorCommandSchema.parse(r.body);
    return game.submit(id(r), userId, seat, command);
  });
  app.post(match + "/concede", async (r) => {
    const { userId } = await me(r);
    const { seat } = P.MirrorConcedeSchema.parse(r.body);
    return game.concede(id(r), userId, seat);
  });
  app.get(match + "/replay", async (r) => {
    const { userId } = await me(r);
    const { catalog, result } = await game.replay(id(r), userId);
    if (!catalog) fail(404);
    return P.MirrorReplaySchema.parse({ catalog, result });
  });
}
