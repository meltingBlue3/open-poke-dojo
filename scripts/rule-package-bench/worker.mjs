import assert from "node:assert/strict";
import { readFileSync, writeFileSync, statSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { makeBody, fixtureBytes, shape, sha256, singleProfile } from "./fixture.mjs";
import {
  legacyAccess,
  sourceEvidence,
  verifyRegistry,
  verifyProfile,
} from "./profile-evidence.mjs";

const [operation, tier, directory, adapterPath] = process.argv.slice(2);
const legacyPath = join(directory, tier + ".json");
const basePath = new URL("../../content/packages/cn-multi-7.3-d.json", import.meta.url);
const shardDir = join(directory, tier + "-shards");
const round = (n) => Math.round(n * 1000) / 1000;
const elapsed = (start) => round(performance.now() - start);
const toMiB = (bytes) => round(bytes / 1048576);
const byteSize = (b) => ({ bytes: b.length, gzipBytes: gzipSync(b, { level: 6 }).length });
const p95 = (data) => [...data].sort((a, b) => a - b)[Math.ceil(data.length * 0.95) - 1];
const memory = () => ({
  heapMiB: toMiB(process.memoryUsage().heapUsed),
  rssMiB: toMiB(process.memoryUsage.rss()),
  peakRssMiB: toMiB(process.resourceUsage().maxRSS * 1024),
});
const loadCards = () => import("../../packages/cards/dist/index.js");
const adapter = () => import(pathToFileURL(resolve(adapterPath)));
const phase = {};
let stage = "initialization";
const mirror = "adpz-historic",
  seed = 42;
const adapterArgs = () => ({
  legacyPath,
  directory,
  tier,
  // Tiny offline-generated pin; do not read the legacy corpus in the candidate runtime.
  sha256: readFileSync(join(directory, tier + ".sha256"), "utf8"),
});

// Keep every real invariant: normal deck admission and freezing, simulation then
// replay against the actual version-specific final state. Only mask the known
// release version in comparisons across different packages; compare the complete
// input and event logs (not just which player won) and normalized frozen material.
async function battle(provider, dispose) {
  const imports = performance.now();
  const [
    { expandDeck },
    { materialize },
    { canonical, replayMatch, splitMixSeed },
    { runSimulatedMatch },
  ] = await Promise.all([
    loadCards(),
    import("../../packages/rules/dist/index.js"),
    import("../../packages/engine/dist/index.js"),
    import("../../tools/simulator/dist/index.js"),
  ]);
  phase.battleImportsMs = elapsed(imports);
  const deck = provider.presets.find((p) => p.id === mirror);
  assert(deck);
  const roster = expandDeck(deck.cards);
  const ids = [...new Set(roster)];
  const started = performance.now();
  const profile = provider.resolveProfile
    ? await provider.resolveProfile(deck.format, ids)
    : provider.profiles[deck.format];
  const material = materialize(profile.content, profile.rules, { A: roster, B: roster });
  const freezeMs = elapsed(started);
  assert(material);
  const firstFreezeMemory = memory();
  // The first cold query is reported separately; benchmark repeated takes no shortcuts.
  const warm = [];
  for (let i = 0; i < 15; i++) {
    const since = performance.now();
    const p = provider.resolveProfile
      ? await provider.resolveProfile(deck.format, ids)
      : provider.profiles[deck.format];
    assert(materialize(p.content, p.rules, { A: roster, B: roster }));
    warm.push(performance.now() - since);
  }
  // Rehydrate precisely the persisted frozen material and drop the indexed
  // runtime handle BEFORE simulation/replay. Neither operation may consult it.
  const restored = JSON.parse(canonical(material));
  assert.equal(canonical(restored), canonical(material));
  if (dispose) await dispose();
  const config = {
    matchId: "rule-package-scale",
    decks: restored.rosters,
    content: restored.content,
    rules: restored.rules,
    random: { version: "xoshiro128ss-v1", seed: splitMixSeed(seed) },
  };
  stage = "simulate";
  const simStart = performance.now();
  const game = runSimulatedMatch({ ...config, seed });
  const simulateMs = elapsed(simStart);
  assert(game.ended && game.state.result);
  assert.deepEqual(game.invariantViolations, []);
  stage = "replay";
  const replayStart = performance.now();
  const replay = replayMatch(config, game.state.inputs, game.state);
  assert.equal(replay.status, "verified", String(replay.field));
  const frozen = canonical({
    ...material,
    content: { ...material.content, version: "benchmark-version" },
  });
  return {
    mirror,
    seed,
    freezeMs,
    warmFreezeP95Ms: round(p95(warm)),
    firstFreezeMemory,
    restoredFromSerializedFrozenMaterial: true,
    providerClosedBeforeReplay: Boolean(dispose),
    sourceVersion: material.content.version,
    selectedPrints: Object.keys(material.content.prints).length,
    selectedDefinitions: Object.keys(material.content.definitions).length,
    normalizedFrozenBytes: Buffer.byteLength(frozen),
    frozenSha256: sha256(frozen),
    inputsSha256: sha256(canonical(game.state.inputs)),
    eventsSha256: sha256(canonical(game.state.events)),
    commits: game.commits,
    turns: game.turns,
    result: game.state.result,
    replay: replay.status,
    simulateMs,
    replayMs: elapsed(replayStart),
  };
}

async function openLegacy(path, expectedFileSha256) {
  const { readPackage } = await loadCards();
  const io = performance.now();
  const bytes = readFileSync(path);
  phase.fileReadMs = elapsed(io);
  if (expectedFileSha256) assert.equal(sha256(bytes), expectedFileSha256);
  const started = performance.now();
  let hashed = null;
  const provider = readPackage(bytes, (canonical) => {
    const hashStart = performance.now();
    phase.parseSchemaAndCanonicalBodyMs = round(hashStart - started);
    const digest = sha256(canonical);
    hashed = performance.now();
    phase.bodyHashMs = round(hashed - hashStart);
    return digest;
  });
  phase.compileMs = round(performance.now() - hashed);
  return provider;
}

function shardManifest() {
  const manifest = readFileSync(join(shardDir, "manifest.json"));
  assert.equal(sha256(manifest), readFileSync(join(shardDir, "manifest.sha256"), "utf8"));
  return JSON.parse(manifest);
}

// Verification and switch measurements happen separately from cold-start/match
// timings. Shards deliberately release the prior registry, unlike a cache of
// every opened format. No provider receives the synthetic v2 oracle at startup.
async function verifyAll() {
  const oracle = JSON.parse(readFileSync(join(directory, tier + ".oracle.json")));
  const profiles = [];
  const progressPath = process.env.OPD_BENCH_PROGRESS;
  const checkpoint = (nextFormat) => {
    if (!progressPath) return;
    writeFileSync(
      progressPath,
      JSON.stringify({
        nextFormat,
        profiles,
        verifiedProfiles: profiles.filter((p) => !p.error).length,
        verifiedPresets: profiles.reduce((sum, p) => sum + (p.verifiedPresets ?? 0), 0),
        complete: false,
      }),
    );
  };
  checkpoint(null);
  let registry, close;
  const start = performance.now();
  if (operation === "verify-legacy") registry = legacyAccess(await openLegacy(legacyPath));
  else if (operation === "verify-indexed") {
    const result = await (await adapter()).open(adapterArgs());
    registry = result.provider;
    close = result.close;
  }
  const registryOpenMs = elapsed(start);
  if (registry) verifyRegistry(registry, oracle);
  const manifests = registry ? null : shardManifest();
  if (manifests)
    assert.deepEqual(
      manifests.map((r) => r.format),
      oracle.profiles.map((p) => p.format),
    );
  try {
    for (const expected of oracle.profiles) {
      // A native heap abort midway through a wide-format shard must not erase
      // already checked profiles or make partial correctness look complete.
      checkpoint(expected.format);
      if (registry) {
        const result = await verifyProfile(registry, expected);
        profiles.push(result);
        continue;
      }
      const selected = manifests.find((r) => r.format === expected.format);
      if (selected.error) {
        profiles.push({ format: expected.format, status: "rejected", error: selected.error });
        continue;
      }
      globalThis.gc();
      const t = performance.now();
      const shard = legacyAccess(
        await openLegacy(join(shardDir, selected.format + ".json"), selected.sha256),
      );
      const openMs = elapsed(t);
      assert.deepEqual(shard.formats, [expected.format]);
      assert.equal(shard.version, oracle.version);
      profiles.push({ ...(await verifyProfile(shard, expected)), openMs });
    }
  } finally {
    if (close) await close();
  }
  checkpoint(null);
  registry = undefined;
  close = undefined;
  globalThis.gc();
  return {
    registryOpenMs,
    profiles,
    verifiedProfiles: profiles.filter((p) => !p.error).length,
    verifiedPresets: profiles.reduce((sum, p) => sum + (p.verifiedPresets ?? 0), 0),
    complete: profiles.every((p) => !p.error),
    closedMemory: memory(),
  };
}

async function run() {
  globalThis.gc();
  const baseMemory = memory();
  stage = operation;
  if (operation === "fixture") {
    const original = readFileSync(basePath);
    const t = performance.now();
    const body = makeBody(JSON.parse(original), tier);
    const bytes = fixtureBytes(body);
    if (tier === "real") assert(original.equals(bytes), "fixture encoder changed canonical D");
    writeFileSync(legacyPath, bytes);
    writeFileSync(join(directory, tier + ".sha256"), JSON.parse(bytes).sha256);
    return { fixtureMs: elapsed(t), ...shape(body), ...byteSize(bytes), fileSha256: sha256(bytes) };
  }
  if (operation === "build-legacy") {
    const { buildPackage } = await loadCards();
    const bytes = readFileSync(legacyPath);
    const { schemaVersion: _schema, sha256: _sha, ...source } = JSON.parse(bytes);
    const started = performance.now();
    const built = buildPackage(source, sha256);
    phase.buildMs = elapsed(started);
    assert(Buffer.from(built).equals(bytes), "reference fixture and production builder differ");
    return { ...phase, verifiedBytes: built.length };
  }
  if (operation === "build-shards") {
    const { buildPackage, readPackage } = await loadCards();
    const { schemaVersion: _schema, sha256: _sha, ...body } = JSON.parse(readFileSync(legacyPath));
    mkdirSync(shardDir, { recursive: true });
    const rows = [],
      started = performance.now();
    for (const f of body.formats) {
      let bytes;
      const selected = singleProfile(body, f);
      try {
        bytes = buildPackage(selected, sha256);
      } catch (error) {
        if (error.message !== "RESOURCE_LIMIT") throw error;
        rows.push({ format: f.id, status: "rejected", error: error.message });
        continue;
      }
      const pkg = readPackage(bytes, sha256);
      assert.deepEqual(pkg.formats, [f.id]);
      writeFileSync(join(shardDir, f.id + ".json"), bytes);
      rows.push({
        format: f.id,
        sha256: sha256(bytes),
        ...byteSize(bytes),
        prints: selected.prints.length,
        definitions: selected.revisions.length,
      });
    }
    const manifest = Buffer.from(JSON.stringify(rows));
    writeFileSync(join(shardDir, "manifest.json"), manifest);
    writeFileSync(join(shardDir, "manifest.sha256"), sha256(manifest));
    return {
      buildAndVerifyMs: elapsed(started),
      complete: rows.every((row) => !row.error),
      bytes: rows.reduce((s, r) => s + (r.bytes ?? 0), 0) + manifest.length + 64,
      gzipBytes:
        rows.reduce((s, r) => s + (r.gzipBytes ?? 0), 0) +
        gzipSync(manifest, { level: 6 }).length +
        gzipSync(sha256(manifest), { level: 6 }).length,
      storedPrintRows: rows.reduce((s, r) => s + (r.prints ?? 0), 0),
      storedDefinitionRows: rows.reduce((s, r) => s + (r.definitions ?? 0), 0),
      rows,
    };
  }
  if (operation === "prepare") return (await (await adapter()).prepare(adapterArgs())) ?? {};
  if (operation === "oracle") {
    const document = JSON.parse(readFileSync(legacyPath));
    const t = performance.now();
    const evidence = await sourceEvidence(document);
    writeFileSync(join(directory, tier + ".oracle.json"), JSON.stringify(evidence));
    return {
      oracleMs: elapsed(t),
      profiles: evidence.profiles.length,
      presets: document.presets.length,
    };
  }
  if (operation.startsWith("verify-")) return verifyAll();
  if (operation === "diagnose") {
    const { readContentJson, canonicalBytes, packageBodySchema } = await loadCards();
    const bytes = readFileSync(legacyPath);
    const t = performance.now();
    const { schemaVersion: _v, sha256: embedded, ...raw } = readContentJson(bytes);
    phase.parseStrictMs = elapsed(t);
    const schemaStart = performance.now();
    const data = packageBodySchema.parse(raw);
    phase.bodySchemaMs = elapsed(schemaStart);
    const bodyStart = performance.now();
    const canonical = canonicalBytes({ schemaVersion: 2, ...data });
    phase.canonicalBodyMs = elapsed(bodyStart);
    const hashStart = performance.now();
    assert.equal(sha256(canonical), embedded);
    return { ...phase, bodyHashMs: elapsed(hashStart) };
  }
  let provider,
    other = {},
    close;
  const start = performance.now();
  if (operation === "read-legacy") provider = await openLegacy(legacyPath);
  else if (operation === "read-shard" || operation === "read-wide-shard") {
    const manifest = shardManifest();
    // Target format is known to this first-match scenario. Cold start measures
    // that format ready; switching to another requires another strict read.
    const format =
      operation === "read-wide-shard"
        ? tier === "real"
          ? "standard"
          : "expanded"
        : "era-blacephalon-adpz-abcd";
    const selected = manifest.find((f) => f.format === format);
    assert(selected);
    if (selected.error) throw Error(selected.error);
    provider = await openLegacy(join(shardDir, selected.format + ".json"), selected.sha256);
    other.openedShardBytes = selected.bytes;
  } else if (operation === "open") {
    const result = await (await adapter()).open(adapterArgs());
    ({ provider = result, metrics: other = {}, close } = result);
  } else throw Error("Unknown operation: " + operation);
  const readyMs = elapsed(start),
    processToReadyMs = round(performance.now());
  globalThis.gc();
  const readyMemory = memory();
  if (operation === "read-wide-shard") {
    // No existing deck is declared under the synthetic all-admitted format.
    // This probes widest-format readiness, not a substituted test match.
    return {
      readyMs,
      processToReadyMs,
      baseMemory,
      readyMemory,
      ...phase,
      ...other,
      profile: provider.format,
      admittedPrints: Object.keys(provider.profiles[provider.format].content.prints).length,
    };
  }
  stage = "freeze";
  const dispose = close
    ? async () => {
        const fn = close;
        close = undefined;
        if (fn) await fn();
      }
    : undefined;
  try {
    const sample = await battle(provider, dispose);
    // Assert version metadata on the real snapshot too, not just a normalized hash.
    assert.equal(
      sample.sourceVersion,
      tier === "real" ? "cn-multi-7.3-d" : "scale-synthetic-" + tier,
    );
    return {
      readyMs,
      processToReadyMs,
      baseMemory,
      readyMemory,
      ...phase,
      ...other,
      battle: sample,
    };
  } finally {
    if (dispose) await dispose();
  }
}

const started = performance.now();
try {
  const value = await run();
  console.log(
    JSON.stringify({
      status: "ok",
      ...value,
      totalWorkerMs: elapsed(started),
      endMemory: memory(),
    }),
  );
} catch (error) {
  console.log(
    JSON.stringify({
      status: "error",
      stage,
      error: String(error.message),
      ...phase,
      totalWorkerMs: elapsed(started),
      endMemory: memory(),
      inputBytes: (() => {
        try {
          return statSync(legacyPath).size;
        } catch {
          return null;
        }
      })(),
    }),
  );
  process.exitCode = 1;
}
