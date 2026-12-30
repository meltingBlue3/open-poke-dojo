import { comparePrintId } from "../packages/cards/dist/print-id.js";
// Node 24+. Run after pnpm build. Each tier gets a fresh process; parent-only
// preparation of samples never contributes to worker RSS or first-query time.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { packageProvider } from "../apps/server/dist/content.js";
import {
  createBrowseCatalog,
  parseBrowseIndex,
  readBrowseIndexBytes,
} from "../apps/server/dist/catalog/browse.js";
import { DEFAULT_RULE_SCRIPTS, materialize } from "../packages/rules/dist/index.js";
import { expandDeck } from "../packages/cards/dist/index.js";

const usage = "card-browse-bench --package PACKAGE.json (--index PRIVATE_INDEX.json | --synthetic)";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const round = (n) => Math.round(n * 1000) / 1000;
const encoded = (object) => Buffer.from(JSON.stringify(object));
const sizes = (bytes) => ({ bytes: bytes.length, gzipBytes: gzipSync(bytes).length });
const timers = (fn) => {
  const samples = [];
  let result;
  for (let i = 0; i < 33; i++) {
    const start = performance.now();
    result = fn();
    const elapsed = performance.now() - start;
    if (i >= 3) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  return {
    samples: samples.length,
    p50Ms: round(samples[14]),
    p95Ms: round(samples[28]),
    rows: result.rows?.length ?? Object.keys(result.cards ?? {}).length,
  };
};

function worker(pkgPath, indexPath) {
  const boot = performance.now();
  const startRss = process.memoryUsage.rss();
  const provider = packageProvider(readFileSync(pkgPath));
  const packageLoaded = performance.now();
  const bytes = readBrowseIndexBytes(indexPath);
  const input = parseBrowseIndex(bytes);
  const validated = performance.now();
  const catalog = createBrowseCatalog(provider, input);
  const manifestReady = performance.now();
  const format = provider.catalog.formats[0];
  const request = { limit: "48", availability: "all" };
  const sentFirst = performance.now(),
    first = catalog.page(format, request),
    firstReady = performance.now();
  const rssAtFirstPage = process.memoryUsage.rss();
  const seen = new Set(),
    idsFromInput = new Set(input.prints.map((r) => r.printId));
  for (const profile of Object.values(provider.profiles))
    for (const id of Object.keys(profile.content.prints)) idsFromInput.add(id);
  let last = first,
    lastCursor = null,
    pages = 0,
    walkMaxBytes = 0;
  for (;;) {
    assert(last.rows.length > 0 && last.rows.length <= 48);
    assert.equal(last.total, idsFromInput.size);
    walkMaxBytes = Math.max(walkMaxBytes, encoded(last).length);
    pages++;
    for (const row of last.rows) {
      assert(!seen.has(row.printId) && idsFromInput.has(row.printId));
      seen.add(row.printId);
    }
    if (!last.nextCursor) break;
    lastCursor = last.nextCursor;
    last = catalog.page(format, { ...request, cursor: lastCursor });
  }
  assert.equal(seen.size, idsFromInput.size);
  const profile = provider.profiles[format];
  const firstId = Object.keys(profile.content.prints)[0];
  const named = input.prints.find((r) => r.setCode && r.collectorNumber);
  const cases = {
    commonChinese: { q: "火" },
    numericId: { q: firstId },
    setNumber: { q: named ? named.setCode + " " + named.collectorNumber : "UNKNOWN" },
    noMatch: { q: "OPD-NO-SUCH-PRINT-×" },
    categoryAndAttribute: { category: "pokemon", attributes: "2" },
    onlyPlayable: { availability: "playable" },
    firstPage: {},
    lastPage: lastCursor ? { cursor: lastCursor } : {},
  };
  const queries = Object.fromEntries(
    Object.entries(cases).map(([k, q]) => [
      k,
      timers(() => catalog.page(format, { ...request, ...q })),
    ]),
  );
  assert.equal(queries.noMatch.rows, 0);
  assert(queries.numericId.rows > 0);
  if (named) assert(queries.setNumber.rows > 0);
  const known = Object.keys(profile.content.prints);
  const playablePage = catalog.page(format, { ...request, ...cases.onlyPlayable });
  assert.equal(playablePage.total, known.length);
  assert(
    playablePage.rows.every(
      (row) =>
        row.availability === "playable" && Object.hasOwn(profile.content.prints, row.printId),
    ),
  );
  const ids = known.slice(0, 60).join(",");
  queries.exactLookup = timers(() => catalog.lookup(format, { ids }));
  assert.equal(queries.exactLookup.rows, Math.min(known.length, 60));
  const preset = provider.presets.find((x) => x.format === format);
  assert(preset, "First format must have a preset for the frozen-match check");
  const roster = expandDeck(preset.cards);
  const material = materialize(
    profile.content,
    profile.rules,
    { A: roster, B: roster },
    DEFAULT_RULE_SCRIPTS,
  );
  assert(material);
  const frozen = encoded(material);
  const aggregate = {
    sourcePrints: input.prints.length,
    visibleUnion: first.total,
    format,
    indexSha256: input.revision,
    cold: {
      packageMs: round(packageLoaded - boot),
      indexReadAndValidateMs: round(validated - packageLoaded),
      createManifestMs: round(manifestReady - validated),
      firstPageMs: round(firstReady - sentFirst),
      startToFirstPageMs: round(firstReady - boot),
    },
    rssBytes: {
      start: startRss,
      atFirstPage: rssAtFirstPage,
      peak: process.resourceUsage().maxRSS * 1024,
    },
    bytes: {
      index: sizes(bytes),
      manifest: sizes(encoded(catalog.manifest)),
      firstPage: sizes(encoded(first)),
      lastPage: sizes(encoded(last)),
      maxPageRaw: walkMaxBytes,
    },
    traversal: { pages, unique: seen.size },
    queries,
    frozenMirror: { bytes: frozen.length, sha256: hash(frozen) },
  };
  return aggregate;
}

function syntheticRows(provider) {
  const seen = new Map();
  for (const p of Object.values(provider.profiles)) {
    for (const id of Object.keys(p.content.prints)) {
      if (seen.has(id)) continue;
      const f = p.summary?.(id) ?? p.catalog[id];
      seen.set(id, {
        printId: id,
        name: f.name,
        category: f.category,
        attribute: f.attribute ?? null,
        setCode: f.setCode ?? null,
        collectorNumber: f.collectorNumber ?? null,
        mark: null,
      });
    }
  }
  for (let i = 0; seen.size < 21696; i++) {
    const id = "cn:" + (1_000_000 + i);
    seen.set(id, {
      printId: id,
      name: ["测试火卡", "测试水卡", "测试物品", "测试能量"][i % 4] + (i % 631),
      category: ["pokemon", "pokemon", "trainer", "energy"][i % 4],
      attribute: i % 4 < 2 ? (i % 4) + 2 : null,
      setCode: "DEMO" + (i % 23),
      collectorNumber: String(i % 221),
      mark: null,
    });
  }
  return { schemaVersion: 2, sourceSnapshotId: "synthetic-growth", prints: [...seen.values()] };
}

function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  if (args[0] === "worker" && args.length === 3) {
    console.log(JSON.stringify(worker(args[1], args[2])));
    return;
  }
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      package: { type: "string" },
      index: { type: "string" },
      synthetic: { type: "boolean" },
    },
  });
  if (
    !values.package ||
    Number(!!values.index) + Number(!!values.synthetic) !== 1 ||
    tokens.length !== 2
  )
    throw Error(usage);
  const pkg = readFileSync(values.package),
    provider = packageProvider(pkg);
  const indexBytes = values.synthetic
    ? encoded(syntheticRows(provider))
    : readBrowseIndexBytes(values.index);
  const input = parseBrowseIndex(indexBytes);
  const sourceSnapshotId = JSON.parse(indexBytes.toString()).sourceSnapshotId;
  const playable = new Set(
    Object.values(provider.profiles).flatMap((p) => Object.keys(p.content.prints)),
  );
  // Downsample deterministically, keeping the same supported cards in every tier.
  const core = input.prints.filter((r) => playable.has(r.printId)),
    other = input.prints.filter((r) => !playable.has(r.printId));
  const sizesToRun = [
    ...new Set([500, 2000, input.prints.length].filter((n) => n <= input.prints.length)),
  ].sort((a, b) => a - b);
  const report = {
    kind: "browse_query_benchmark",
    source: values.synthetic ? "synthetic_growth_plus_package" : "supplied_projection",
    sourceSnapshotId,
    sourceSha256: hash(indexBytes),
    packageSha256: hash(pkg),
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpu: cpus()[0]?.model,
    },
    scope:
      "Isolated Node production catalog read/validate/query/lookup only; not HTTP, database, active match server, mobile rendering, transfer time or a deployment memory limit guarantee.",
    tiers: [],
  };
  const dir = mkdtempSync(join(tmpdir(), "opd-browse-bench-"));
  try {
    for (const count of sizesToRun) {
      const file = join(dir, count + ".json");
      if (count === input.prints.length)
        writeFileSync(file, indexBytes, { flag: "wx", mode: 0o600 });
      else {
        const prints = [...core, ...other]
          .slice(0, count)
          .sort((a, b) => comparePrintId(a.printId, b.printId));
        writeFileSync(file, encoded({ schemaVersion: 2, sourceSnapshotId, prints }), {
          flag: "wx",
          mode: 0o600,
        });
      }
      const child = spawnSync(
        process.execPath,
        [fileURLToPath(import.meta.url), "worker", values.package, file],
        { encoding: "utf8", timeout: 180000, maxBuffer: 1024 * 1024 },
      );
      if (child.status !== 0)
        throw Error(child.stderr || child.error?.message || "Benchmark worker failed");
      report.tiers.push(JSON.parse(child.stdout));
    }
    assert(new Set(report.tiers.map((t) => t.frozenMirror.sha256)).size === 1);
    console.log(JSON.stringify(report));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
try {
  main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : "Benchmark failed");
  process.exitCode = 1;
}
