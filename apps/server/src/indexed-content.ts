import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  type BigIntStats,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { pathToFileURL } from "node:url";
import {
  cardFace,
  contentLimits,
  freeze,
  type FormatInfo,
  type PresetDeck,
} from "@open-poke-dojo/cards";
import type { ImportFace } from "@open-poke-dojo/cards/client";
import type {
  CardDefinition,
  CardDefinitionId,
  GameplayCardId,
  MatchContentBundle,
  MatchRuleset,
} from "@open-poke-dojo/engine";
import { z } from "zod";
import {
  packageProvider,
  type DiscoveryFace,
  type IndexedProvider,
  type ProfileAccess,
} from "./content.js";

const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u),
  packageSha256: sha,
  artifactSha256: sha,
  artifactFile: z.string(),
});
const maxArtifactBytes = 2 * 1024 ** 3;
const maxManifestBytes = 8192;
const bad = (why = "INVALID_INDEXED_PACKAGE"): never => {
  throw Error(why);
};
function boundedRead(file: string, limit: number) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd, { bigint: true });
    if (!st.isFile() || st.size <= 0n || st.size > BigInt(limit)) bad("PACKAGE_FILE_LIMIT");
    const bytes = Buffer.alloc(Number(st.size));
    for (let pos = 0; pos < bytes.length;) {
      const n = readSync(fd, bytes, pos, bytes.length - pos, pos);
      if (!n) bad("TRUNCATED_PACKAGE");
      pos += n;
    }
    if (!sameFile(st, fstatSync(fd, { bigint: true }))) bad("CHANGED_PACKAGE");
    return bytes;
  } finally {
    closeSync(fd);
  }
}
const sameFile = (a: BigIntStats, b: BigIntStats) =>
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.size === b.size &&
  a.ctimeNs === b.ctimeNs &&
  a.mtimeNs === b.mtimeNs;
function readJson<T>(text: SQLOutputValue | undefined): T {
  if (typeof text !== "string") return bad();
  return JSON.parse(text) as T;
}

/** The operator supplies a trusted compiler manifest in an immutable release directory.
 * The names and hash below bind its exact file, not a later SQLite journal/WAL overlay.
 * Integrity checks detect damage or mixed artifacts, not a malicious replacement publisher. */
export function openIndexedProvider(manifestPath: string): IndexedProvider {
  const manifest = manifestSchema.parse(
    JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(boundedRead(manifestPath, maxManifestBytes)),
    ),
  );
  if (manifest.artifactFile !== manifest.artifactSha256 + ".sqlite") bad();
  const path = resolve(dirname(manifestPath), manifest.artifactFile);
  const fd = openSync(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  let db: DatabaseSync | undefined;
  try {
    const before = fstatSync(fd, { bigint: true });
    if (!before.isFile() || before.size <= 0n || before.size > BigInt(maxArtifactBytes))
      bad("PACKAGE_FILE_LIMIT");
    const hash = createHash("sha256");
    const buf = Buffer.allocUnsafe(256 * 1024);
    for (let pos = 0; pos < Number(before.size);) {
      const n = readSync(fd, buf, 0, Math.min(buf.length, Number(before.size) - pos), pos);
      if (!n) bad("TRUNCATED_PACKAGE");
      hash.update(buf.subarray(0, n));
      pos += n;
    }
    if (hash.digest("hex") !== manifest.artifactSha256) bad("PACKAGE_ARTIFACT_MISMATCH");
    db = new DatabaseSync(pathToFileURL(path).href + "?mode=ro&immutable=1", {
      readOnly: true,
      allowExtension: false,
    });
    db.exec(
      "PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA mmap_size=0; PRAGMA cache_size=-4096;",
    );
    if (db.prepare("PRAGMA user_version").get()?.user_version !== 1) bad("PACKAGE_SCHEMA_MISMATCH");
    const meta = db.prepare("SELECT version,package_sha256 FROM metadata LIMIT 2").all();
    if (
      meta.length !== 1 ||
      meta[0]!.version !== manifest.version ||
      meta[0]!.package_sha256 !== manifest.packageSha256
    )
      bad("PACKAGE_METADATA_MISMATCH");
    if (
      !sameFile(before, fstatSync(fd, { bigint: true })) ||
      !sameFile(before, lstatSync(path, { bigint: true }))
    )
      bad("CHANGED_PACKAGE");
    return fromDatabase(db, manifest.version, manifest.packageSha256);
  } catch (error) {
    db?.close();
    throw error;
  } finally {
    closeSync(fd);
  }
}

export function configuredContent(file: string) {
  // The publication protocol names the pointer manifest.json. Other paths denote the
  // existing v2 development/release inputs with their ORIGINAL parse/size limits.
  return basename(file) === "manifest.json"
    ? openIndexedProvider(file)
    : packageProvider(boundedRead(file, contentLimits.bytes));
}

function fromDatabase(db: DatabaseSync, version: string, digest: string): IndexedProvider {
  const frows = db.prepare("SELECT id,meta_json,rules_json FROM formats ORDER BY ordinal").all();
  if (!frows.length) bad();
  const formats = frows.map((r) => String(r.id));
  const formatMeta = Object.fromEntries(
    frows.map((r) => [String(r.id), readJson<FormatInfo>(r.meta_json)]),
  );
  const presets = db
    .prepare("SELECT preset_json FROM presets ORDER BY ordinal")
    .all()
    .map((r) => readJson<PresetDeck>(r.preset_json));
  const access = profileAccess(db, version);
  const profiles = new Map(
    frows.map((r) => [
      String(r.id),
      access.profile(String(r.id), readJson<MatchRuleset>(r.rules_json)),
    ]),
  );
  let closed = false;
  return Object.freeze({
    digest,
    catalog: freeze({
      catalogNamespace: "package" as const,
      contentVersion: version,
      formats,
      formatMeta,
    }),
    presets: freeze(presets),
    indexed: Object.freeze({
      profile: (format: string) => profiles.get(format),
      known: access.known,
      discovery: access.discovery,
    }),
    close() {
      if (!closed) {
        db.close();
        access.clear();
        closed = true;
      }
    },
  });
}

function profileAccess(db: DatabaseSync, version: string) {
  const members = db.prepare("SELECT print_id FROM members WHERE format_id=? ORDER BY print_id");
  const has = db.prepare("SELECT 1 FROM members WHERE format_id=? AND print_id=?");
  const known = db.prepare("SELECT 1 FROM discovery WHERE print_id=?");
  const discovery = db.prepare(
    "SELECT s.summary_json FROM discovery d CROSS JOIN summaries s ON s.print_id=d.print_id AND s.definition_id=d.definition_id ORDER BY d.print_id",
  );
  const selected = `FROM members m JOIN prints p ON p.print_id=m.print_id
    JOIN bindings b ON b.format_id=m.format_id AND b.gameplay_id=p.gameplay_id`;
  const summaries = db.prepare(
    `SELECT s.summary_json ${selected} JOIN summaries s ON s.print_id=p.print_id AND s.definition_id=b.definition_id WHERE m.format_id=? ORDER BY m.print_id`,
  );
  const named = db.prepare(`SELECT s.summary_json FROM summaries s
    CROSS JOIN prints p ON p.print_id=s.print_id
    CROSS JOIN members m ON m.print_id=p.print_id AND m.format_id=?
    CROSS JOIN bindings b ON b.gameplay_id=p.gameplay_id AND b.format_id=m.format_id AND b.definition_id=s.definition_id
    WHERE s.import_name=? ORDER BY s.print_id`);
  const identity = db.prepare(
    `SELECT p.gameplay_id, b.definition_id ${selected} WHERE m.format_id=? AND m.print_id=?`,
  );
  const revision = db.prepare("SELECT definition_json FROM revisions WHERE definition_id=?");
  const face = db.prepare(
    `SELECT p.print_json,r.definition_json,r.face_json ${selected} JOIN revisions r ON r.definition_id=b.definition_id WHERE m.format_id=? AND m.print_id=?`,
  );
  // Only groups touching the selected definitions can block this opening. Keep all
  // fully contained groups in authoring order; the engine remains the final arbiter.
  const blocked = db.prepare(`WITH wanted(id) AS (SELECT value FROM json_each(?)),
    candidates(ordinal) AS (SELECT DISTINCT t.ordinal FROM wanted w CROSS JOIN unresolved_terms t
      ON t.format_id=? AND t.definition_id=w.id)
    SELECT u.group_json FROM candidates c JOIN unresolved u ON u.format_id=? AND u.ordinal=c.ordinal
    WHERE NOT EXISTS (SELECT 1 FROM json_each(u.group_json) j WHERE j.value NOT IN (SELECT id FROM wanted))
    ORDER BY u.ordinal`);
  let hot: { format: string; has: (id: number) => boolean } | undefined;
  function profile(format: string, rules: MatchRuleset): ProfileAccess {
    return Object.freeze({
      rules: freeze(rules),
      hasPrint: (id: number) => !!has.get(format, id),
      membership() {
        if (hot?.format === format) return hot.has;
        const ids = new Set<number>();
        for (const row of members.iterate(format)) ids.add(Number(row.print_id));
        hot = { format, has: (id: number) => ids.has(id) };
        return hot.has;
      },
      *summaries() {
        for (const r of summaries.iterate(format))
          yield { ...readJson<ImportFace>(r.summary_json), formats: [format] };
      },
      named: (name: string) =>
        named
          .all(format, name)
          .map((r) => ({ ...readJson<ImportFace>(r.summary_json), formats: [format] })),
      face(id: number) {
        const row = face.get(format, id);
        if (!row) return undefined;
        const p = readJson<Parameters<typeof cardFace>[1]>(row.print_json);
        const effective =
          row.face_json === null
            ? undefined
            : readJson<Pick<typeof p, "text" | "slotText">>(row.face_json);
        return freeze(
          cardFace(
            readJson<CardDefinition>(row.definition_json),
            effective ? { ...p, text: effective.text, slotText: effective.slotText } : p,
            [format],
          ),
        );
      },
      contentFor(ids: Iterable<number>) {
        const content: MatchContentBundle = {
          version,
          prints: {},
          definitions: Object.create(null),
        };
        const selectedDefs: string[] = [];
        for (const id of new Set(ids)) {
          const row = identity.get(format, id);
          if (!row) continue;
          const game = row.gameplay_id as GameplayCardId;
          if (!Object.hasOwn(content.definitions, game)) {
            const key = String(row.definition_id),
              def = readJson<CardDefinition>(revision.get(key)?.definition_json);
            if (def.definitionId !== key || def.gameplayId !== game)
              bad("PACKAGE_BINDING_MISMATCH");
            selectedDefs.push(key);
            content.definitions[game] = def;
          }
          content.prints[id] = { printId: id, gameplayId: game, formats: [format] };
        }
        content.unresolvedCombinations = blocked
          .all(JSON.stringify(selectedDefs), format, format)
          .map((r) => readJson<CardDefinitionId[]>(r.group_json));
        return content;
      },
    });
  }
  return {
    profile,
    known: (id: number) => !!known.get(id),
    *discovery() {
      for (const r of discovery.iterate()) yield readJson<DiscoveryFace>(r.summary_json);
    },
    clear() {
      hot = undefined;
    },
  };
}
