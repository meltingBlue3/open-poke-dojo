import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { createDatabase, sql } from "../src/index.js";
import { installLegacy } from "./legacy-fixture.js";

const ddl = (file: string) => readFile(new URL("../drizzle/" + file, import.meta.url), "utf8");

test("upgrade the pre-creation-key database once and reject changed migration history", async () => {
  const database = await createDatabase();
  try {
    await installLegacy(database);
    await database.ensureSchema();
    await database.ensureSchema();
    const { db } = database;
    expect((await db.execute(sql`select id from users`)).rows).toEqual([{ id: "legacy" }]);
    await db.execute(sql`select creation_key from matches`);
    const history = await db.execute(sql`select name, sha256 from opd_migrations order by name`);
    expect(history.rows[0]).toEqual({
      name: "0000_initial.sql",
      sha256: createHash("sha256")
        .update(await ddl("0000_initial.sql"))
        .digest("hex"),
    });
    await db.execute(sql`update opd_migrations set sha256 = repeat('0',64)`);
    await expect(database.ensureSchema()).rejects.toThrow(/MIGRATION_HISTORY/);
  } finally {
    await database.close();
  }
});
test("refuse to bless a partial or incompatible baseline, even with the expected table names", async () => {
  const database = await createDatabase();
  try {
    await installLegacy(database);
    const { db } = database;
    await db.execute(sql`alter table matches alter column timers type json using timers::json`);
    await expect(database.ensureSchema()).rejects.toThrow(/BASELINE/);
    await db.execute(sql`alter table matches alter column timers type jsonb using timers::jsonb`);
    await db.execute(sql`drop index match_commands_key`);
    await expect(database.ensureSchema()).rejects.toThrow(/BASELINE/);
    await db.execute(sql`drop table friendships`);
    await expect(database.ensureSchema()).rejects.toThrow(/BASELINE/);
    expect(
      (await db.execute(sql`select to_regclass('opd_migrations') as journal`)).rows[0],
    ).toEqual({ journal: null });
  } finally {
    await database.close();
  }
});

test("an empty database starts with every content channel closed", async () => {
  const database = await createDatabase();
  try {
    await database.ensureSchema();
    const { db } = database;
    const { rows } = await db.execute(sql`select epoch, decision_digest from content_channels`);
    expect(rows).toEqual(Array(8).fill({ epoch: 0, decision_digest: null }));
    expect((await db.execute(sql`select * from content_registry`)).rows).toHaveLength(0);
    await database.ensureSchema();
  } finally {
    await database.close();
  }
});
