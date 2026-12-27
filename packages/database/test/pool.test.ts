import { Pool } from "pg";
import { expect, onTestFinished, test, vi } from "vitest";
import { createDatabase } from "../src/client.js";

// Pool construction is lazy. Neither test opens a socket.
const connectionString =
  "postgresql://app:secret@db.invalid/test?sslmode=verify-full&application_name=opd";
async function idlePool() {
  const database = await createDatabase({ connectionString });
  onTestFinished(() => database.close());
  const pool = database.db.$client;
  if (!(pool instanceof Pool)) throw Error("Expected pg.Pool");
  return pool;
}

test("the external pool bounds connections and retains driver URL parameters", async () => {
  const pool = await idlePool();
  expect(pool.options).toMatchObject({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
  });
});

test("pool errors log only safe codes, even when driver fields include credentials", async () => {
  const pool = await idlePool();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  for (const code of [
    "ECONNRESET",
    connectionString,
    "57P01\nsecret",
    { connectionString },
    undefined,
  ]) {
    pool.emit("error", Object.assign(new Error(connectionString), { code }), { connectionString });
  }
  const base = { level: 50, msg: "database_pool_error" };
  expect(log.mock.calls).toEqual([
    [JSON.stringify({ ...base, code: "ECONNRESET" })],
    ...Array(4).fill([JSON.stringify(base)]),
  ]);
});
