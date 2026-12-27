import { expect, test, vi } from "vitest";
import { sql } from "../src/index.js";
import { temporaryPostgres } from "./cluster.js";

test("after PostgreSQL terminates an idle backend, the next query uses a new connection", async () => {
  const cluster = await temporaryPostgres();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const app = await cluster.connect("opd-idle");
    const admin = await cluster.connect("opd-control");
    const session = async () => {
      const { rows } = await app.db.execute<{ pid: number; name: string }>(
        sql`SELECT pg_backend_pid() AS pid, current_setting('application_name') AS name`,
      );
      return rows[0]!;
    };
    const before = await session();
    expect(before.name).toBe("opd-idle");
    const terminated = await admin.db.execute(sql`
      SELECT pg_terminate_backend(pid) AS stopped FROM pg_stat_activity
      WHERE pid = ${before.pid} AND application_name = 'opd-idle' AND state = 'idle'
    `);
    expect(terminated.rows).toEqual([{ stopped: true }]);
    // Wait for the idle error, never retry the query under test.
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce(), { timeout: 5_000 });
    const after = await session();
    expect(after.name).toBe(before.name);
    expect(after.pid).not.toBe(before.pid);
    expect(log.mock.calls).toEqual([
      [JSON.stringify({ level: 50, msg: "database_pool_error", code: "57P01" })],
    ]);
  } finally {
    log.mockRestore();
    await cluster.close();
  }
});
