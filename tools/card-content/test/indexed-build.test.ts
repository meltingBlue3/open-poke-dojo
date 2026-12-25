import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  truncateSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test } from "vitest";
import {
  buildPackage,
  contentLimits,
  normalizePackageBody,
  readPackage,
} from "@open-poke-dojo/cards";
import { sha256 } from "../src/hash.js";
import { buildIndexedPackage } from "../src/indexed-build.js";
import { auditIndexedBody } from "../src/indexed-audit.js";
import { checkLock, refreshLock } from "../src/authoring-lock.js";
import { deriveMembership } from "../src/membership.js";
import { runContentCli } from "./process.js";

const root = resolve(import.meta.dirname, "../../..");
const bytes = readFileSync(join(root, "content/packages/sample-1.json"));
function sample() {
  const { schemaVersion: _schema, sha256: _sha, ...raw } = JSON.parse(bytes.toString());
  return normalizePackageBody(raw);
}
const dirs: string[] = [];
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "opd-rule-index-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("deterministic v2 identity, first-admitting discovery, deduplicated effective summaries and isolation rows", () => {
  const body = sample();
  const modern = body.formats[0]!;
  const next = structuredClone(modern);
  next.id = "era-next";
  const original = body.revisions.find((r) => r.definition.gameplayId === "ball")!;
  original.face = { text: "original" };
  const later = structuredClone(original);
  later.definition.definitionId = "T0297.new" as typeof later.definition.definitionId;
  later.definition.name = "Next   Ball";
  later.face = { text: "new" };
  body.revisions.push(later);
  next.effectiveDefinitions.find((b) => b.gameplayId === "ball")!.definitionId =
    later.definition.definitionId;
  next.unresolvedCombinations = [[later.definition.definitionId, "B01"]];
  body.formats.push(next);
  body.prints.push({ printId: 999999, gameplayId: "unknown" });
  const classic = readPackage(buildPackage(body, sha256), sha256);
  const dir = temp(),
    out = join(dir, "first");
  const manifest = buildIndexedPackage(body, out);
  expect(manifest.packageSha256).toBe(classic.sha256);
  expect(JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"))).toEqual(manifest);
  expect(sha256(readFileSync(join(out, manifest.artifactFile)))).toBe(manifest.artifactSha256);
  const db = new DatabaseSync(join(out, manifest.artifactFile), { readOnly: true });
  try {
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(1);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(
      db.prepare("SELECT definition_id FROM discovery WHERE print_id=881").get()?.definition_id,
    ).toBe("T0297.2");
    expect(db.prepare("SELECT count(*) AS n FROM discovery").get()?.n).toBe(3);
    expect(db.prepare("SELECT count(*) AS n FROM prints").get()?.n).toBe(4);
    expect(db.prepare("SELECT count(*) AS n FROM summaries").get()?.n).toBe(4);
    expect(
      db.prepare("SELECT import_name FROM summaries WHERE definition_id=?").get("T0297.new")
        ?.import_name,
    ).toBe("Next Ball");
    expect(
      db
        .prepare("SELECT definition_id FROM unresolved_terms ORDER BY definition_id")
        .all()
        .map((r) => r.definition_id),
    ).toEqual(["B01", "T0297.new"]);
    for (const format of classic.formats) {
      const r = classic.profiles[format]!;
      for (const p of Object.values(r.content.prints)) {
        const rev = r.content.definitions[p.gameplayId]!.definitionId;
        const row = db
          .prepare("SELECT summary_json FROM summaries WHERE print_id=? AND definition_id=?")
          .get(p.printId, rev)!;
        expect({ ...JSON.parse(String(row.summary_json)), formats: [format] }).toEqual(
          r.summary!(p.printId),
        );
      }
    }
  } finally {
    db.close();
  }
  body.prints.reverse();
  body.revisions.reverse();
  modern.playablePrintIds.reverse();
  modern.effectiveDefinitions.reverse();
  expect(buildIndexedPackage(body, join(dir, "repeat"))).toEqual(manifest);
  expect(() => buildIndexedPackage(body, out)).toThrow(/EEXIST/);
  expect(readdirSync(out).sort()).toEqual([manifest.artifactFile, "manifest.json"].sort());
});

test("fails closed on cross-record semantic violations and incorrect document identity without publishing anything", () => {
  const dir = temp(),
    out = join(dir, "never");
  const invalid = (edit: (b: ReturnType<typeof sample>) => void, msg: RegExp) => {
    const body = sample();
    edit(body);
    expect(() => buildIndexedPackage(body, out)).toThrow(msg);
    expect(readdirSync(dir)).toEqual([]);
  };
  invalid((b) => b.prints.push(b.prints[0]!), /DUPLICATE_PRINT/);
  invalid((b) => b.revisions.push(b.revisions[0]!), /DUPLICATE_DEFINITION/);
  invalid(
    (b) => (b.formats[0]!.effectiveDefinitions[0]!.definitionId = "B01"),
    /DEFINITION_OWNER_MISMATCH/,
  );
  invalid(
    (b) => (b.formats[0]!.effectiveDefinitions[0]!.definitionId = "absent"),
    /UNKNOWN_DEFINITION/,
  );
  invalid((b) => b.formats[0]!.effectiveDefinitions.pop(), /MISSING_BINDING/);
  invalid((b) => b.formats[0]!.playablePrintIds.pop(), /UNUSED_BINDING/);
  invalid((b) => b.formats[0]!.unresolvedCombinations.push(["absent"]), /INVALID_COMBINATION/);
  invalid((b) => b.formats[0]!.unresolvedCombinations.push(["B01", "B01"]), /INVALID_COMBINATION/);
  invalid((b) => (b.presets[0]!.cards = [{ count: 60, printId: 1 }]), /INVALID_PRESET/);
  invalid((b) => {
    const d = b.revisions.find((r) => r.definition.category === "pokemon")!.definition;
    if (d.category === "pokemon") d.evolvesFrom = "unmatched";
  }, /evolution/);
  invalid((b) => (b.prints[0]!.text = "\ud800"), /unpaired surrogate/);
  invalid((b) => {
    const d = b.revisions.find((r) => r.definition.category === "trainer")!.definition;
    if (d.category === "trainer") d.effect.push({ kind: "behavior", id: "unregistered-plugin" });
    expect(() => auditIndexedBody(b)).toThrow(/unregistered card behavior/);
  }, /unregistered card behavior/);
  expect(() =>
    buildIndexedPackage({ ...JSON.parse(bytes.toString()), sha256: "0".repeat(64) }, out),
  ).toThrow(/PACKAGE_DIGEST_MISMATCH/);
  expect(() =>
    buildIndexedPackage({ ...JSON.parse(bytes.toString()), schemaVersion: 3 }, out),
  ).toThrow();
  expect(readdirSync(dir)).toEqual([]);
});

test("checked CLI can refresh a review lock and build above the monolithic size limit without admitting raw prints", async () => {
  const dir = temp(),
    source = join(dir, "source"),
    write = (file: string, value: unknown) =>
      writeFileSync(join(source, file), JSON.stringify(value));
  for (const d of ["cards", "formats", "presets", "eligibility"])
    mkdirSync(join(source, d), { recursive: true });
  const seed = JSON.parse(
    readFileSync(join(root, "tools/card-content/examples/starter.json"), "utf8"),
  );
  write("release.json", { version: seed.version });
  write("cards/seed.json", { prints: seed.prints, revisions: seed.revisions });
  write("reviewed-definitions.json", seed.reviewedDefinitions);
  write("eligibility/policies.json", seed.eligibility.policies);
  write("eligibility/facts.json", seed.eligibility.facts);
  seed.formats.forEach((f: unknown, i: number) => write("formats/" + i + ".json", f));
  seed.presets.forEach((p: unknown, i: number) => write("presets/" + i + ".json", p));
  const text = "a".repeat(1024 * 1024);
  for (let i = 0; i < 17; i++)
    write("cards/extra-" + i + ".json", {
      prints: [{ printId: 25000 + i, gameplayId: "not-admitted", text }],
      revisions: [],
    });
  const call = (op: string, ...args: string[]) =>
    runContentCli(dir, op, "--input", "source", ...args);
  expect((await call("build-indexed", "--out", "release")).stderr).toContain(
    "STALE_AUTHORING_LOCK",
  );
  const reviewed = await call("refresh-lock");
  expect(reviewed.status, reviewed.stderr).toBe(0);
  const checked = await call("check-source");
  expect(checked.status, checked.stderr).toBe(0);
  expect(JSON.parse(checked.stdout).sha256).toBe(JSON.parse(reviewed.stdout).sha256);
  const legacy = await call("build", "--out", "huge.json");
  expect(legacy.stderr).toContain("RESOURCE_LIMIT");
  expect(existsSync(join(dir, "huge.json"))).toBe(false);
  const compiled = await call("build-indexed", "--out", "release");
  expect(compiled.status, compiled.stderr).toBe(0);
  const m = JSON.parse(compiled.stdout);
  expect(m.packageSha256).toBe(JSON.parse(reviewed.stdout).sha256);
  const db = new DatabaseSync(join(dir, "release", m.artifactFile), { readOnly: true });
  try {
    expect(db.prepare("SELECT COUNT(*) n FROM prints").get()?.n).toBe(seed.prints.length + 17);
    expect(db.prepare("SELECT COUNT(*) n FROM members WHERE print_id>=25000").get()?.n).toBe(0);
  } finally {
    db.close();
  }
  write("authoring.lock.json", {});
  expect((await call("build-indexed", "--out", "stale")).stderr).toContain("STALE_AUTHORING_LOCK");
  expect(existsSync(join(dir, "stale"))).toBe(false);
  truncateSync(join(source, "cards/extra-0.json"), contentLimits.bytes + 1);
  expect((await call("refresh-lock")).stderr).toContain("RESOURCE_LIMIT");
}, 60_000);

test("the indexed compiler admits aggregate documents over 500,000 nodes, not oversized individual rows", () => {
  const body = sample();
  const slotText = Object.fromEntries(Array.from({ length: 29 }, (_, i) => ["slot" + i, "x"]));
  for (let i = 0; i < 17_000; i++)
    body.prints.push({ printId: 25_000 + i, gameplayId: "unadmitted", slotText });
  expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(contentLimits.bytes);
  expect(() => buildPackage(body, sha256)).toThrow(/RESOURCE_LIMIT/);
  const dir = temp();
  const manifest = buildIndexedPackage(body, join(dir, "indexed"));
  expect(manifest.packageSha256).toBe(auditIndexedBody(body).sha256);
  const db = new DatabaseSync(join(dir, "indexed", manifest.artifactFile), { readOnly: true });
  try {
    expect(db.prepare("SELECT count(*) AS n FROM prints").get()?.n).toBe(body.prints.length);
    expect(db.prepare("SELECT count(*) AS n FROM members").get()?.n).toBe(3);
  } finally {
    db.close();
  }
  const oversize = sample();
  oversize.prints[0]!.text = "x".repeat(contentLimits.bytes);
  expect(() => buildIndexedPackage(oversize, join(dir, "oversize"))).toThrow(/RESOURCE_LIMIT/);
  expect(existsSync(join(dir, "oversize"))).toBe(false);
}, 60_000);

test("large generated locks compare exactly without relaxing duplicate-key or stale review checks", () => {
  const starter = JSON.parse(
    readFileSync(join(root, "tools/card-content/examples/starter.json"), "utf8"),
  );
  const { lock } = deriveMembership(starter, false);
  const ids = Array.from({ length: 20_000 }, (_, i) => i + 1);
  lock.formats = Array.from({ length: 26 }, (_, i) => ({
    ...lock.formats[0]!,
    id: "era-lock-" + i,
    playablePrintIds: ids,
  }));
  const dir = temp();
  const path = refreshLock(dir, lock);
  expect(() => checkLock(dir, lock)).not.toThrow();
  const bytes = readFileSync(path, "utf8");
  writeFileSync(path, bytes.replace('"schemaVersion": 1', '"schemaVersion": 2'));
  expect(() => checkLock(dir, lock)).toThrow(/STALE_AUTHORING_LOCK/);
  truncateSync(path, Math.max(contentLimits.bytes, Buffer.byteLength(bytes)) + 1);
  expect(() => checkLock(dir, lock)).toThrow(/STALE_AUTHORING_LOCK/);
  writeFileSync(path, '{"schemaVersion":1,"schemaVersion":1}');
  expect(() => checkLock(dir, deriveMembership(starter, false).lock)).toThrow(/duplicate key/);
}, 30_000);
