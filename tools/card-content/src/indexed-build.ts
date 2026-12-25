import { createHash } from "node:crypto";
import {
  closeSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  canonicalBytes,
  normalizePackageBody,
  publicFormat,
  type PackageBody,
} from "@open-poke-dojo/cards";
import { visitAuditedProfiles } from "./indexed-audit.js";
import { z } from "zod";
import { indexedPackageSha } from "./indexed-digest.js";

const schema = `
  PRAGMA user_version=1;
  CREATE TABLE metadata(version TEXT NOT NULL,package_sha256 TEXT NOT NULL) STRICT;
  CREATE TABLE formats(id TEXT PRIMARY KEY,ordinal INTEGER NOT NULL UNIQUE,meta_json TEXT NOT NULL,rules_json TEXT NOT NULL) STRICT;
  CREATE TABLE presets(id TEXT PRIMARY KEY,format_id TEXT NOT NULL REFERENCES formats(id),ordinal INTEGER NOT NULL UNIQUE,preset_json TEXT NOT NULL) STRICT;
  CREATE TABLE revisions(definition_id TEXT PRIMARY KEY,gameplay_id TEXT NOT NULL,definition_json TEXT NOT NULL,face_json TEXT) STRICT;
  CREATE TABLE prints(print_id INTEGER PRIMARY KEY,gameplay_id TEXT NOT NULL,print_json TEXT NOT NULL) STRICT;
  CREATE TABLE bindings(format_id TEXT NOT NULL REFERENCES formats(id),gameplay_id TEXT NOT NULL,definition_id TEXT NOT NULL REFERENCES revisions(definition_id),PRIMARY KEY(format_id,gameplay_id)) STRICT, WITHOUT ROWID;
  CREATE TABLE members(format_id TEXT NOT NULL REFERENCES formats(id),print_id INTEGER NOT NULL REFERENCES prints(print_id),PRIMARY KEY(format_id,print_id)) STRICT, WITHOUT ROWID;
  CREATE TABLE summaries(print_id INTEGER NOT NULL REFERENCES prints(print_id),definition_id TEXT NOT NULL REFERENCES revisions(definition_id),summary_json TEXT NOT NULL,import_name TEXT NOT NULL,PRIMARY KEY(print_id,definition_id)) STRICT, WITHOUT ROWID;
  CREATE INDEX summaries_by_name ON summaries(import_name,print_id,definition_id);
  CREATE TABLE discovery(print_id INTEGER PRIMARY KEY,definition_id TEXT NOT NULL,FOREIGN KEY(print_id,definition_id) REFERENCES summaries(print_id,definition_id)) STRICT;
  CREATE TABLE unresolved(format_id TEXT NOT NULL REFERENCES formats(id),ordinal INTEGER NOT NULL,group_json TEXT NOT NULL,PRIMARY KEY(format_id,ordinal)) STRICT, WITHOUT ROWID;
  CREATE TABLE unresolved_terms(format_id TEXT NOT NULL,definition_id TEXT NOT NULL REFERENCES revisions(definition_id),ordinal INTEGER NOT NULL,PRIMARY KEY(format_id,definition_id,ordinal),FOREIGN KEY(format_id,ordinal) REFERENCES unresolved(format_id,ordinal)) STRICT, WITHOUT ROWID;
`;

const json = (v: unknown) => Buffer.from(canonicalBytes(v)).toString("utf8");
const envelope = z.strictObject({
  schemaVersion: z.literal(2),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  version: z.unknown(),
  prints: z.unknown(),
  revisions: z.unknown(),
  formats: z.unknown(),
  presets: z.unknown(),
});
function normalized(input: unknown) {
  if (
    input &&
    typeof input === "object" &&
    (Object.hasOwn(input, "schemaVersion") || Object.hasOwn(input, "sha256"))
  ) {
    const { schemaVersion: _schemaVersion, sha256, ...source } = envelope.parse(input);
    return { body: normalizePackageBody(source), expectedSha: sha256 };
  }
  return { body: normalizePackageBody(input) };
}

function populate(db: DatabaseSync, body: PackageBody, logicalSha: string) {
  db.exec("PRAGMA foreign_keys = ON; BEGIN;");
  db.exec(schema);
  const insert = (table: string, args: number) =>
    db.prepare(`INSERT INTO ${table} VALUES (${Array<string>(args).fill("?").join(",")})`);
  insert("metadata", 2).run(body.version, logicalSha);
  const revision = insert("revisions", 4),
    print = insert("prints", 3),
    format = insert("formats", 4),
    preset = insert("presets", 4),
    binding = insert("bindings", 3),
    member = insert("members", 2),
    summary = insert("summaries", 4),
    discover = insert("discovery", 2),
    combination = insert("unresolved", 3),
    term = insert("unresolved_terms", 3);
  const stored = new Map<number, Set<string>>();
  let formatOrdinal = 0;
  visitAuditedProfiles(body, (f, profile) => {
    // All global identifiers and rule definitions have now been validated.
    if (formatOrdinal === 0) {
      for (const { definition: d, face } of body.revisions)
        revision.run(d.definitionId, d.gameplayId, json(d), face ? json(face) : null);
      for (const p of body.prints) print.run(p.printId, p.gameplayId, json(p));
    }
    format.run(f.id, formatOrdinal++, json(publicFormat(f)), json(profile.rules));
    for (const b of f.effectiveDefinitions) binding.run(f.id, b.gameplayId, b.definitionId);
    for (const id of f.playablePrintIds) {
      member.run(f.id, id);
      const gameplay = profile.content.prints[id]!.gameplayId;
      const rev = profile.content.definitions[gameplay]!.definitionId;
      const cached = stored.get(id);
      if (cached?.has(rev)) continue;
      const { formats: _formats, ...projection } = profile.summary!(id)!;
      const importName = projection.name.trim().replace(/\s+/gu, " ");
      summary.run(id, rev, json(projection), importName);
      if (!cached) {
        discover.run(id, rev);
        stored.set(id, new Set([rev]));
      } else cached.add(rev);
    }
    f.unresolvedCombinations.forEach((group, ordinal) => {
      combination.run(f.id, ordinal, json(group));
      for (const rev of group) term.run(f.id, rev, ordinal);
    });
  });
  body.presets.forEach((p, i) => preset.run(p.id, p.format, i, json(p)));
  db.exec("COMMIT");
}

function fileSha(path: string) {
  const hash = createHash("sha256"),
    buf = Buffer.allocUnsafe(256 * 1024),
    fd = openSync(path, "r");
  try {
    let bytes;
    while ((bytes = readSync(fd, buf, 0, buf.length, null)) !== 0)
      hash.update(buf.subarray(0, bytes));
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}

/** Checked package source or previously compiled v2 document. The CLI first
 * re-derives reviewed membership and checks its lock; a raw catalog is never
 * a source of playable definitions. Output is published only to a new path. */
export function buildIndexedPackage(input: unknown, outDir: string) {
  const { body, expectedSha } = normalized(input);
  const packageSha256 = indexedPackageSha(body);
  if (expectedSha && expectedSha !== packageSha256) throw Error("PACKAGE_DIGEST_MISMATCH");
  const target = resolve(outDir);
  const temp = mkdtempSync(join(dirname(target), "." + basename(target) + ".building-"));
  try {
    const path = join(temp, "building.sqlite");
    const db = new DatabaseSync(path);
    try {
      populate(db, body, packageSha256);
    } finally {
      db.close();
    }
    const artifactSha256 = fileSha(path),
      artifactFile = artifactSha256 + ".sqlite";
    const manifest = {
      schemaVersion: 1 as const,
      version: body.version,
      packageSha256,
      artifactSha256,
      artifactFile,
    };
    const metadata = join(temp, "manifest.json");
    writeFileSync(metadata, canonicalBytes(manifest), { flag: "wx" });
    // Reserve the directory exclusively. link() is also no-clobber. The small
    // manifest is the commit marker: it only appears after the artifact exists.
    mkdirSync(target);
    let linked = false;
    try {
      linkSync(path, join(target, artifactFile));
      linked = true;
      linkSync(metadata, join(target, "manifest.json"));
    } catch (error) {
      if (linked) rmSync(join(target, artifactFile));
      throw error;
    }
    return manifest;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
