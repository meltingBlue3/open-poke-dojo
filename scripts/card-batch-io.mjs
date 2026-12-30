import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { resolve, dirname, join, basename, relative, sep, isAbsolute } from "node:path";
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  existsSync,
  realpathSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import prettier from "prettier";

export const read = (path) => JSON.parse(readFileSync(path, "utf8"));
export const sha = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const csv = (value) =>
  value
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
export function options(strings, flags) {
  const spec = Object.fromEntries([
    ...strings.map((k) => [k, { type: "string" }]),
    ...flags.map((k) => [k, { type: "boolean" }]),
  ]);
  const { values } = parseArgs({ options: spec });
  if (values["dry-run"] && (values.write || values.apply)) throw Error("Conflicting write modes");
  return values;
}
export const sourcePath = (values) => resolve(values.source ?? "content/source");
export function shards(source) {
  const dir = join(source, "cards");
  return readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .map((n) => {
      const file = join(dir, n);
      return { file, ...read(file) };
    });
}
export function databasePath(v) {
  if (v.silver !== undefined && v.db !== undefined) throw Error("Choose --silver or --db");
  const path = v.silver ?? v.db ?? process.env.OPD_BATCH_SQLITE ?? process.env.OPD_SOURCE_SQLITE;
  if (!path) throw Error("Pass --silver or --db, or set OPD_BATCH_SQLITE");
  return path;
}
function physical(p) {
  const x = resolve(p);
  return existsSync(x) ? realpathSync.native(x) : join(physical(dirname(x)), basename(x));
}
export function guardReports(v, paths) {
  const source = physical(sourcePath(v)),
    db = physical(databasePath(v)),
    visited = new Set();
  const dbStat = statSync(db, { bigint: true });
  for (const out of paths) {
    const x = physical(out),
      rel = relative(source, x),
      key = process.platform === "win32" ? x.toLowerCase() : x;
    if (!rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)))
      throw Error("Report cannot replace source content");
    if (visited.has(key)) throw Error("Duplicate report destination");
    visited.add(key);
    const st = existsSync(x) && statSync(x, { bigint: true });
    if (!relative(db, x) || (st && st.dev === dbStat.dev && st.ino === dbStat.ino))
      throw Error("Report cannot replace source SQLite");
  }
}
export function rows(values) {
  const path = databasePath(values);
  const url = pathToFileURL(resolve(path));
  url.search = "?mode=ro&immutable=1";
  const db = new DatabaseSync(url.href, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON");
    return db
      .prepare(
        "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards ORDER BY id",
      )
      .all();
  } finally {
    db.close();
  }
}
export function projection(rows) {
  return sha(
    [...rows]
      .sort((a, b) => a.id - b.id)
      .map((r) => [
        r.id,
        r.name,
        r.yoren_code,
        r.card_type,
        r.commodity_code,
        r.list_json,
        r.detail_json,
      ]),
  );
}
export const formatted = (path, data) => formatText(path, JSON.stringify(data));
export async function formatText(path, text) {
  return prettier.format(text, {
    ...(await prettier.resolveConfig(resolve("package.json"))),
    filepath: path,
  });
}
export function write(path, bytes, flag = "w") {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  writeFileSync(path, bytes, { flag });
}
export const dump = (path, data) => write(path, JSON.stringify(data, null, 2) + "\n");
export function cli(url, main) {
  if (process.argv[1] && url === pathToFileURL(resolve(process.argv[1])).href) {
    Promise.resolve()
      .then(main)
      .then((result) => console.log(JSON.stringify(result, null, 2)))
      .catch((err) => {
        console.error(err.message);
        process.exitCode = 1;
      });
  }
}
