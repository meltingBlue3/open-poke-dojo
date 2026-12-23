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
export async function createDatabase(options: DatabaseOptions = {}) {
  const pool = options.connectionString
    ? new Pool({ connectionString: options.connectionString })
    : null;
  pool?.on("error", () => console.error(JSON.stringify({ level: 50, msg: "database_pool_error" })));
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
