import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sql, type SQL } from "drizzle-orm";

const migrations = [
  "0000_initial.sql",
  "0001_content_releases.sql",
  "0002_match_bindings.sql",
  "0003_catalog_ref.sql",
  "0004_content_audit.sql",
];
interface Session {
  execute(query: SQL): PromiseLike<{ rows: Record<string, unknown>[] }>;
}

// Fingerprint the original tables after the creation_key upgrade. Column order
// differs on pre-key installs. Use logical names instead of object IDs.
async function baseline(tx: Session) {
  const { rows } = await tx.execute(sql`
    with legacy as (
      select oid, relname from pg_class where relnamespace = current_schema()::regnamespace
        and relkind = 'r' and relname in (
          'users','sessions','trainer_profiles','decks','friendships','friend_requests',
          'matches','match_commands','match_rule_events','match_presentation_events','match_results'
        )
    )
    select t.relname as name, 'column' as kind, a.attname as member,
      format_type(a.atttypid, a.atttypmod) as definition, a.attnotnull as required,
      pg_get_expr(d.adbin,d.adrelid) as fallback
    from legacy t join pg_attribute a on a.attrelid=t.oid
      left join pg_attrdef d on d.adrelid=t.oid and d.adnum=a.attnum
    where a.attnum>0 and not a.attisdropped
    union all
    select t.relname,'constraint',c.conname,pg_get_constraintdef(c.oid),c.convalidated,null
    from legacy t join pg_constraint c on c.conrelid=t.oid where c.contype in ('p','u','f','c')
    union all
    select t.relname,'index',i.relname,pg_get_indexdef(x.indexrelid),x.indisvalid,null
    from legacy t join pg_index x on x.indrelid=t.oid join pg_class i on i.oid=x.indexrelid
  `);
  return rows.length
    ? createHash("sha256")
        .update(JSON.stringify(rows.map((r) => JSON.stringify(r)).sort()))
        .digest("hex")
    : null;
}

export async function migrate(tx: Session) {
  await tx.execute(sql`set local search_path = public, pg_temp`);
  await tx.execute(sql`select pg_advisory_xact_lock(1768424199, 1)`);
  await tx.execute(sql`create table if not exists opd_migrations(
    name text primary key, sha256 text not null, applied_at timestamptz not null default clock_timestamp()
  )`);
  const { rows } = await tx.execute(sql`select name, sha256 from opd_migrations order by name`);
  if (rows.length > migrations.length) throw Error("MIGRATION_HISTORY");
  for (const [index, name] of migrations.entries()) {
    const ddl = await readFile(new URL("../drizzle/" + name, import.meta.url), "utf8");
    const digest = createHash("sha256").update(ddl).digest("hex");
    const previous = rows[index];
    if (previous) {
      if (previous.name !== name || previous.sha256 !== digest)
        throw Error("MIGRATION_HISTORY: " + name);
      continue;
    }
    // The immutable initial DDL contains only simple statements. Later scripts
    // use explicit boundaries so function bodies can contain semicolons.
    const legacy = index === 0 && (await baseline(tx));
    const statements = ddl.split(index === 0 ? ";" : "--> statement-breakpoint");
    for (const statement of statements) {
      if (legacy && !statement.trim().startsWith("ALTER TABLE")) continue;
      if (statement.trim()) await tx.execute(sql.raw(statement));
    }
    if (index === 0) {
      const actual = await baseline(tx);
      if (actual !== "0dda29bccd3c7363401c827575d516c601d29be3ab5abc00abb5b65a23da2640")
        throw Error("BASELINE_MISMATCH: " + actual);
    }
    await tx.execute(sql`insert into opd_migrations(name, sha256) values(${name},${digest})`);
  }
}
