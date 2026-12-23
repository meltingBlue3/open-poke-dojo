import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";
import { io } from "socket.io-client";
import { createDatabase } from "@open-poke-dojo/database";
import { createDojoServer } from "../src/app.js";
import { httpServer, runtimePolicy } from "../src/http/runtime.js";
import { readiness } from "../src/http/readiness.js";
import { sample } from "./sample.js";

const browserOrigin = "https://dojo.example.test:9443";

it("requires exact origins in production, including scheme and port", () => {
  for (const value of [
    undefined,
    "",
    "*",
    "null",
    "file:///tmp",
    "https://*.example.test",
    "https://user:password@example.test",
    browserOrigin + "/path",
    browserOrigin + "?x=1",
    browserOrigin + ",",
  ]) {
    expect(() => runtimePolicy({ NODE_ENV: "production", CORS_ORIGIN: value })).toThrow(
      "CORS_ORIGIN",
    );
  }
  const policy = runtimePolicy({
    NODE_ENV: "production",
    CORS_ORIGIN: browserOrigin + ", https://other.test",
  });
  for (const origin of [browserOrigin, "https://other.test", undefined])
    expect(policy.allows(origin)).toBe(true);
  for (const origin of [
    "null",
    "https://dojo.example.test",
    "http://dojo.example.test:9443",
    browserOrigin + ".example",
  ])
    expect(policy.allows(origin)).toBe(false);
  expect(runtimePolicy({}).allows("http://localhost:5173")).toBe(true);
});

it("uses one SQL operation even if many probes outlive the deadline, and retries once it completes", async () => {
  vi.useFakeTimers();
  try {
    const slow = Promise.withResolvers<void>();
    const select = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce(undefined);
    const ready = readiness(select, 100);
    const first = ready();
    expect(ready()).toBe(first);
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toBe(false);
    expect(await ready()).toBe(false);
    expect(select).toHaveBeenCalledTimes(1);
    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(await ready()).toBe(true);
    expect(select).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("logs only safe 500 metadata and ignores forwarded identity", async () => {
  const logs: string[] = [];
  const app = httpServer(true, { write: (line) => logs.push(line) });
  app.post("/example/:id", () => {
    throw new Error("db_password_fixture");
  });
  app.get("/who", async (r) => ({ ip: r.ip, protocol: r.protocol }));
  try {
    const res = await app.inject({
      method: "POST",
      url: "/example/private_id?token=query_fixture",
      headers: {
        authorization: "Bearer auth_fixture",
        cookie: "test=cookie_fixture",
        "request-id": "request_fixture",
      },
      payload: { cards: ["card_fixture"], password: "password_fixture" },
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Request refused" });
    const peer = await app.inject({
      method: "GET",
      url: "/who",
      headers: {
        "x-forwarded-for": "192.0.2.99",
        "x-forwarded-proto": "https",
      },
    });
    expect(peer.json()).toEqual({ ip: "127.0.0.1", protocol: "http" });
    const records = logs.flatMap((line) =>
      line
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s)),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        level: 50,
        msg: "request_failed",
        method: "POST",
        route: "/example/:id",
        statusCode: 500,
        reqId: expect.any(String),
      }),
    );
    expect(logs.join("")).not.toMatch(/_fixture|private_id/);
  } finally {
    await app.close();
  }
});

it("applies one configured origin to HTTP, polling and WebSocket, and detects a lost database", async () => {
  vi.stubEnv("CORS_ORIGIN", browserOrigin);
  const db = await createDatabase();
  let closed = false;
  try {
    const server = await createDojoServer({ db, provider: sample() });
    try {
      const base = await server.listen(0),
        health = base + "/api/health";
      const denied = "https://other.example.test";
      for (const origin of [browserOrigin, denied]) {
        const preflight = await fetch(health, {
          method: "OPTIONS",
          headers: { origin, "access-control-request-method": "GET" },
        });
        expect(preflight.headers.get("access-control-allow-origin")).toBe(
          origin === denied ? null : origin,
        );
        const polling = await fetch(base + "/socket.io/?EIO=4&transport=polling", {
          headers: { origin },
        });
        expect(polling.status).toBe(origin === denied ? 403 : 200);
        expect(polling.headers.get("access-control-allow-origin")).toBe(
          origin === denied ? null : origin,
        );
        await polling.text();
        // An allowed browser reaches Socket.IO session authentication. A denied
        // browser never establishes the underlying WebSocket transport.
        const socket = io(base, {
          autoConnect: false,
          transports: ["websocket"],
          reconnection: false,
          extraHeaders: { Origin: origin },
        });
        try {
          const error = new Promise<Error>((resolve) => socket.once("connect_error", resolve));
          socket.connect();
          expect((await error).message).toBe(
            origin === denied ? "websocket error" : "Unauthorized",
          );
        } finally {
          socket.close();
        }
      }
      expect(await (await fetch(health)).json()).toEqual({ ok: true, driver: "pglite" });
      await db.close();
      closed = true;
      const offline = await fetch(health);
      expect(offline.status).toBe(503);
      expect(offline.headers.get("cache-control")).toBe("no-store");
      expect(await offline.json()).toEqual({ ok: false });
    } finally {
      await server.close();
    }
  } finally {
    vi.unstubAllEnvs();
    if (!closed) await db.close();
  }
});

it("does not print private configuration or exception details on a production startup failure", async () => {
  const failure = promisify(execFile)(process.execPath, ["apps/server/dist/main.js"], {
    env: {
      NODE_ENV: "production",
      OPD_CONTENT_PACKAGE: "fixture-private-package-that-does-not-exist",
    },
  });
  await expect(failure).rejects.toMatchObject({
    code: 1,
    stdout: "",
    stderr: '{"level":50,"msg":"server_start_failed"}\n',
  });
});
