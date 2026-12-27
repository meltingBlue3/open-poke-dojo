import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as postgres } from "drizzle-orm/node-postgres";
import { drizzle as embedded } from "drizzle-orm/pglite";
import * as schema from "./schema.js";
import { migrate } from "./migrate.js";
export interface DatabaseOptions {
  connectionString?: string;
  dataDir?: string;
}

// pg evicts a failed idle client. Log only SQLSTATE or known socket codes,
// never the error, client, or connection details.
const safeCode =
  /^(?:[A-Z0-9]{5}|ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN)$/u;
function poolError(error: NodeJS.ErrnoException) {
  const value = error.code;
  const code = typeof value === "string" && safeCode.test(value) ? value : undefined;
  console.error(JSON.stringify({ level: 50, msg: "database_pool_error", code }));
}

export async function createDatabase(options: DatabaseOptions = {}) {
  const pool = options.connectionString
    ? new Pool({
        connectionString: options.connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        keepAlive: true,
      })
    : null;
  pool?.on("error", poolError);
  const local = pool ? null : new PGlite(options.dataDir);
  const db = pool ? postgres(pool, { schema }) : embedded(local!, { schema });
  return {
    db,
    driver: pool ? ("pg" as const) : ("pglite" as const),
    async ensureSchema() {
      await db.transaction((tx) => migrate(tx));
    },
    async close() {
      if (pool) await pool.end();
      else await local!.close();
    },
  };
}
export type DojoDatabase = Awaited<ReturnType<typeof createDatabase>>;
