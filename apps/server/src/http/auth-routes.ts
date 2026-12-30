import type { FastifyInstance, FastifyRequest } from "fastify";
import * as P from "@open-poke-dojo/protocol";
import type { authService } from "../sessions/auth.js";
import type { IO } from "../realtime/socket.js";
import type { Coordinator } from "../rooms/coordinator.js";
import type { RateLimiter } from "./rate-limit.js";

export function bearerToken(r: FastifyRequest): string | undefined {
  return /^Bearer (.+)$/i.exec(r.headers.authorization ?? "")?.[1];
}

function disconnectSockets(
  io: IO,
  predicate: (data: { userId: string; token: string }) => boolean,
) {
  for (const socket of io.sockets.sockets.values()) {
    if (predicate(socket.data)) socket.disconnect(true);
  }
}

export function authRoutes(
  app: FastifyInstance,
  auth: ReturnType<typeof authService>,
  io: IO,
  game: Coordinator,
  limiter: RateLimiter,
) {
  const me = (r: FastifyRequest) => auth.resolve(bearerToken(r));

  app.post("/api/auth/register", async (r, reply) => {
    limiter.check("register", r.ip, reply);
    const body = P.RegisterRequestSchema.parse(r.body);
    reply.code(201);
    return auth.register(body);
  });

  app.post("/api/auth/login", async (r, reply) => {
    limiter.check("login", r.ip, reply);
    const body = P.LoginRequestSchema.parse(r.body);
    limiter.check("loginAccount", body.email.toLowerCase(), reply);
    return auth.login(body);
  });

  app.post("/api/auth/logout", async (r) => {
    const token = bearerToken(r);
    await auth.resolve(token);
    await auth.logout(token!);
    disconnectSockets(io, (data) => data.token === token);
    return P.LogoutResponseSchema.parse({ ok: true });
  });

  app.post("/api/auth/password", async (r, reply) => {
    const token = bearerToken(r);
    const user = await auth.resolve(token);
    limiter.check("accountMutation", user.userId, reply);
    const body = P.ChangePasswordRequestSchema.parse(r.body);
    await auth.changePassword(user.userId, token!, body);
    disconnectSockets(io, (data) => data.userId === user.userId && data.token !== token);
    return P.ChangePasswordResponseSchema.parse({ ok: true });
  });

  app.delete("/api/auth/account", async (r, reply) => {
    const token = bearerToken(r);
    const user = await auth.resolve(token);
    limiter.check("accountMutation", user.userId, reply);
    const body = P.DeleteAccountRequestSchema.parse(r.body);
    await auth.deleteAccount(
      user.userId,
      user.trainerId,
      body.password,
      async () => (await game.repo.listActiveMatchesForUser(user.userId)).length > 0,
    );
    disconnectSockets(io, (data) => data.userId === user.userId);
    return P.DeleteAccountResponseSchema.parse({ deleted: true });
  });

  app.get("/api/auth/me", async (r) => ({ profile: (await me(r)).profile }));
}
