import { readFile } from "node:fs/promises";
import { sql, type DojoDatabase } from "../src/index.js";

export async function installLegacy({ db }: DojoDatabase) {
  const initial = await readFile(new URL("../drizzle/0000_initial.sql", import.meta.url), "utf8");
  const baseline = initial.split("ALTER TABLE")[0]!;
  for (const statement of baseline.replace("creation_key text UNIQUE,", "").split(";")) {
    if (statement.trim()) await db.execute(sql.raw(statement));
  }
  await db.execute(sql`insert into users(id) values ('legacy')`);
}
