import { expect, it } from "vitest";
import { eq, sessions } from "@open-poke-dojo/database";
import { createDojoServer } from "../src/app.js";
import { verificationProvider } from "../src/content.js";
import { authService } from "../src/sessions/auth.js";
import { api, once, pair, player, registerTestUser } from "./helpers.js";

it("removes guest auth, revokes sessions on logout, changes password, and deletes account safely", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0);
    const pub = api(server);

    // Guest login endpoint is removed
    await pub("auth/guest", {}, "POST", 404);

    // Security headers are set on API responses
    const healthRes = await server.app.inject({ method: "GET", url: "/api/health" });
    expect(healthRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(healthRes.headers["x-frame-options"]).toBe("DENY");
    expect(healthRes.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(healthRes.headers["content-security-policy"]).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );

    // Register & verify logout revokes session in DB
    const alice = await registerTestUser(server);
    const aliceReq = api(server, alice.token);
    expect((await aliceReq("auth/me")).profile.guest).toBe(false);
    expect(await aliceReq("auth/logout", {}, "POST", 200)).toEqual({ ok: true });
    await aliceReq("auth/me", undefined, "GET", 401);

    // Login twice (2 devices); changing password keeps current session and revokes other session
    const sess1 = await pub("auth/login", { email: alice.email, password: alice.password });
    const sess2 = await pub("auth/login", { email: alice.email, password: alice.password });
    const req1 = api(server, sess1.token);
    const req2 = api(server, sess2.token);

    await req1(
      "auth/password",
      { currentPassword: "wrong-password", newPassword: "new-password-456" },
      "POST",
      401,
    );
    expect(
      await req1("auth/password", {
        currentPassword: alice.password,
        newPassword: "new-password-456",
      }),
    ).toEqual({ ok: true });

    // Current session stays valid; other session is revoked; old password fails
    expect((await req1("auth/me")).profile.trainerId).toBe(alice.profile.trainerId);
    await req2("auth/me", undefined, "GET", 401);
    await pub("auth/login", { email: alice.email, password: alice.password }, "POST", 401);
    const relogin = await pub("auth/login", {
      email: alice.email,
      password: "new-password-456",
    });
    expect(relogin.profile.trainerId).toBe(alice.profile.trainerId);

    // Pair Alice and Bob in a live match + friendship to verify delete-account protections
    const aliceSocket = await player(server, url, relogin.token);
    const bob = await player(server, url);
    const bobProfile = (await bob.request("auth/me")).profile;

    const reqAlert = once(bob.socket, "friend:request");
    const friendReq = await aliceSocket.request(
      "friends/request",
      { toTrainerId: bobProfile.trainerId },
      "POST",
      201,
    );
    await reqAlert;
    await bob.request("friends/requests/" + friendReq.id + "/respond", { accept: true });
    expect((await bob.request("friends")).friends).toHaveLength(1);

    const matchId = await pair(aliceSocket, bob);

    // Wrong password rejected; active match blocks account deletion with 409
    await aliceSocket.request("auth/account", { password: "wrong" }, "DELETE", 401);
    await aliceSocket.request("auth/account", { password: "new-password-456" }, "DELETE", 409);

    // Concede match so account can be deleted
    const ended = once(bob.socket, "battle:result");
    await aliceSocket.request(`matches/${matchId}/concede`, {});
    await ended;

    // Delete Alice's account
    expect(
      await aliceSocket.request("auth/account", { password: "new-password-456" }, "DELETE", 200),
    ).toEqual({ deleted: true });

    // Alice's session and credentials no longer work; Bob's friend list is cleaned; Bob's match history & replay survive
    await aliceSocket.request("auth/me", undefined, "GET", 401);
    await pub("auth/login", { email: alice.email, password: "new-password-456" }, "POST", 401);
    expect((await bob.request("friends")).friends).toEqual([]);
    const bobHistory = (await bob.request("matches/history")).history;
    expect(bobHistory).toHaveLength(1);
    expect((await bob.request(`matches/${matchId}/replay`)).result.matchId).toBe(matchId);

    bob.socket.close();
  } finally {
    await server.close();
  }
});

it("enforces rate limits with 429 and Retry-After and purges expired sessions", async () => {
  const server = await createDojoServer({
    provider: await verificationProvider(),
    rateLimit: {
      register: { max: 2, windowMs: 60_000 },
      loginAccount: { max: 2, windowMs: 60_000 },
      login: { max: 10, windowMs: 60_000 },
    },
  });
  try {
    const pub = api(server);
    const u1 = await registerTestUser(server);
    await registerTestUser(server);

    // Third register from same IP triggers 429
    const regBlocked = await server.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "third@dojo.example", password: "password-123" },
    });
    expect(regBlocked.statusCode).toBe(429);
    expect(Number(regBlocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);

    // Login attempts against same email trigger per-account 429
    await pub("auth/login", { email: u1.email, password: "wrong" }, "POST", 401);
    await pub("auth/login", { email: u1.email, password: "wrong" }, "POST", 401);
    const loginBlocked = await server.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: u1.email, password: u1.password },
    });
    expect(loginBlocked.statusCode).toBe(429);
    expect(Number(loginBlocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);

    // Expired session purge cleans stale rows
    await server.db.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 10_000) })
      .where(eq(sessions.token, u1.token));
    await authService(server.db).purgeExpiredSessions();
    const remaining = await server.db.db
      .select()
      .from(sessions)
      .where(eq(sessions.token, u1.token));
    expect(remaining).toEqual([]);
  } finally {
    await server.close();
  }
});
