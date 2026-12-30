import { execFile } from "node:child_process";
import { isDeepStrictEqual as same, promisify } from "node:util";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
  cli,
  options,
  shards,
  sourcePath,
  read,
  write,
  formatted,
  formatText,
} from "./card-batch-io.mjs";

export function appendReviewed(old, cards) {
  const known = new Set(old),
    missing = new Set();
  for (const shard of cards)
    for (const { definition: d } of shard.revisions) {
      if (typeof d.definitionId !== "string" || !d.definitionId.trim())
        throw Error("Missing definitionId");
      if (!known.has(d.definitionId)) missing.add(d.definitionId);
    }
  return [...old, ...[...missing].sort()];
}
export function expand(value) {
  const ids = new Set();
  for (const token of String(value)
    .split(/[,\s]+/u)
    .filter(Boolean)) {
    const m = /^([1-9]\d*)(?:\.\.([1-9]\d*))?$/u.exec(token);
    if (!m) throw Error("Invalid print range: " + token);
    const a = Number(m[1]),
      b = Number(m[2] ?? m[1]);
    if (!Number.isSafeInteger(b) || b < a || b - a > 100000)
      throw Error("Unsafe print range: " + token);
    for (let i = a; i <= b; i++) ids.add(i);
  }
  return ids;
}
function compact(ids) {
  const parts = [];
  let first, last;
  const flush = () => parts.push(first === last ? String(first) : first + ".." + last);
  for (const n of [...ids].sort((a, b) => a - b)) {
    if (first === undefined) {
      first = last = n;
      continue;
    }
    if (n !== last + 1) {
      flush();
      first = n;
    }
    last = n;
  }
  if (first !== undefined) flush();
  return parts.join(",");
}
function idsOrFile(value) {
  if (!existsSync(value)) return expand(value);
  const text = readFileSync(value, "utf8").trim();
  if (!/^[{[]/u.test(text)) return expand(text);
  const data = JSON.parse(text),
    items = Array.isArray(data) ? data : data.items;
  if (!Array.isArray(items)) throw Error("Invalid print manifest");
  return expand(items.map((x) => x?.printId ?? x).join(","));
}
function addPrints(fmt, requested, cards, locked, sourceKey) {
  if (fmt.membership?.kind !== "reviewed-practice") throw Error("Target must be reviewed-practice");
  const seen = expand(locked?.playablePrints ?? "");
  const prints = new Map(cards.flatMap((s) => s.prints.map((p) => [p.printId, p])));
  const mem = fmt.membership,
    groups = (mem.exceptionGroups ??= []);
  const sources = new Set(groups.map((g) => g.source));
  const added = [];
  for (const id of requested) {
    const print = prints.get(id);
    if (!print) throw Error("Unregistered print: " + id);
    if (seen.has(id)) continue;
    const matches = groups.filter(
      (x) => x.setCode === print.setCode && (!sourceKey || x.source === sourceKey),
    );
    let [g] = matches;
    if (!sourceKey && matches.length > 1)
      throw Error("Ambiguous exception group: " + print.setCode);
    if (!g) {
      const source =
        sourceKey ?? mem.evidence?.source ?? (sources.size === 1 ? [...sources][0] : undefined);
      if (!source) throw Error("Missing reviewed evidence source: " + id);
      g = { setCode: print.setCode, source, printRanges: [] };
      groups.push(g);
    }
    const complete = expand(g.printRanges.join(","));
    if (!complete.has(id)) {
      complete.add(id);
      g.printRanges = [compact(complete)];
      added.push(id);
    }
  }
  return added;
}
export function protectHistory(old, fresh, target, allowed = []) {
  for (const key of ["formats", "rosters"])
    for (const prev of old[key]) {
      const next = fresh[key].find((x) => x.id === prev.id);
      if (same(prev, next)) continue;
      if (key === "formats" && prev.id === target && allowed.length && next) {
        const expected = new Set([...expand(prev.playablePrints), ...allowed]);
        if (same(expected, expand(next.playablePrints)) && same(prev.rules, next.rules)) {
          const shape = ({ exceptionsCount: _count, exceptionsSha256: _digest, ...rest }) => rest;
          if (same(shape(prev.membership), shape(next.membership))) continue;
        }
      }
      throw Error("Historical lock drift: " + key + "/" + prev.id);
    }
}
function formatFile(v, src) {
  if (Boolean(v.format) !== Boolean(v["add-prints"]))
    throw Error("Use --format and --add-prints together");
  if (!v.format) return null;
  const file = basename(v.format),
    expected = join(src, "formats", file);
  if (resolve(v.format) !== expected && v.format !== file && v.format !== "formats/" + file)
    throw Error("Format must be under source/formats");
  if (!file.endsWith(".json") || !existsSync(expected)) throw Error("Unknown format: " + file);
  return join("formats", file);
}
async function registerSource(stage, v) {
  const key = v["source-key"],
    uri = v["source-uri"],
    revision = v["source-revision"];
  if ([key, uri, revision].every((x) => x === undefined)) return [];
  if (!key?.trim() || !v.format) throw Error("Evidence requires --source-key and --format");
  const file = join("eligibility", "sources.json"),
    path = join(stage, file);
  const sources = existsSync(path) ? read(path) : {};
  if (Object.hasOwn(sources, key)) {
    const old = sources[key];
    if (
      (uri !== undefined && uri !== old.uri) ||
      (revision !== undefined && revision !== old.revision)
    )
      throw Error("Conflicting evidence source: " + key);
    return [];
  }
  if (!uri?.trim() || !revision?.trim())
    throw Error("New source requires --source-uri and --source-revision");
  write(
    path,
    await formatText(file, JSON.stringify({ ...sources, [key]: { uri, revision } }, null, 2)),
  );
  return [file];
}
const execute = promisify(execFile);
export async function refresh(stage) {
  const cliPath = resolve("tools/card-content/dist/cli.js");
  await execute(process.execPath, [cliPath, "refresh-lock", "--input", stage], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
}
export async function sync(v) {
  const src = sourcePath(v),
    cards = shards(src),
    review = "reviewed-definitions.json",
    lock = "authoring.lock.json";
  const format = formatFile(v, src),
    before = read(join(src, lock)),
    old = read(join(src, review)),
    next = appendReviewed(old, cards);
  const root = mkdtempSync(join(tmpdir(), "opd-batch-sync-")),
    stage = join(root, "source");
  try {
    cpSync(src, stage, { recursive: true, errorOnExist: true, force: false });
    const registered = await registerSource(stage, v);
    if (next.length !== old.length) write(join(stage, review), await formatted(review, next));
    let target,
      added = [];
    if (format) {
      const fmt = read(join(stage, format));
      target = fmt.id;
      added = addPrints(
        fmt,
        idsOrFile(v["add-prints"]),
        cards,
        before.formats.find((f) => f.id === target),
        v["source-key"],
      );
      if (added.length) {
        await refresh(stage);
        protectHistory(before, read(join(stage, lock)), null);
        write(join(stage, format), await formatText(format, JSON.stringify(fmt, null, 2)));
      }
    }
    await refresh(stage);
    protectHistory(before, read(join(stage, lock)), target, added);
    const changed = [review, ...registered, ...(format ? [format] : []), lock].filter(
      (f) =>
        !existsSync(join(src, f)) ||
        !readFileSync(join(src, f)).equals(readFileSync(join(stage, f))),
    );
    if (v.apply)
      for (const file of changed) write(join(src, file), readFileSync(join(stage, file)));
    return {
      mode: v.apply ? "apply" : "dry-run",
      addedDefinitions: next.slice(old.length),
      target,
      addedPrints: added,
      changed,
      historicalFormats: before.formats.length,
      historicalRosters: before.rosters.length,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
cli(import.meta.url, () =>
  sync(
    options(
      ["source", "format", "add-prints", "source-key", "source-uri", "source-revision"],
      ["apply", "dry-run"],
    ),
  ),
);
