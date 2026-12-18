import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as postgres } from "drizzle-orm/node-postgres";
import { drizzle as embedded } from "drizzle-orm/pglite";
import * as schema from "./schema.js";
import { migration } from "./migrate.js";
export interface DatabaseOptions {
  connectionString?: string;
  dataDir?: string;
}
export async function createDatabase(options: DatabaseOptions = {}) {
  const pool = options.connectionString
    ? new Pool({ connectionString: options.connectionString })
    : null;
  pool?.on("error", (err) => console.error("[opd-db] idle pool error:", err.message));
  const local = pool ? null : new PGlite(options.dataDir);
  const db = pool ? postgres(pool, { schema }) : embedded(local!, { schema });
  return {
    db,
    driver: pool ? ("pg" as const) : ("pglite" as const),
    async ensureSchema() {
      const ddl = await migration();
      if (pool) await pool.query(ddl);
      else await local!.exec(ddl);
    },
    async close() {
      if (pool) await pool.end();
      else await local!.close();
    },
  };
}
export type DojoDatabase = Awaited<ReturnType<typeof createDatabase>>;
