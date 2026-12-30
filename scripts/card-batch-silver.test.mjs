import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";
import { formatted, read, write } from "./card-batch-io.mjs";
import { reprints } from "./card-batch-reprints.mjs";
import { readSilver } from "./card-batch-silver.mjs";

let root, source, silver;
const execute = promisify(execFile);
async function run(tool, ...args) {
  const { stdout } = await execute(
    process.execPath,
    ["scripts/card-batch-" + tool + ".mjs", "--source", source, "--silver", silver, ...args],
    { windowsHide: true },
  );
  return JSON.parse(stdout);
}
function fixture(seed) {
  const db = new DatabaseSync(silver);
  try {
    db.exec(seed);
  } finally {
    db.close();
  }
}
const body = "从自己的牌库上方抽取2张卡牌。";
const raw = "\u200c" + body;
const rowHash = "a".repeat(64);
const trainer = { name: "研究员", category: "trainer", subtype: "supporter" };
async function shard(gameplayId, printId, fields = trainer) {
  const path = join(source, "cards", gameplayId + ".json");
  const definition = { gameplayId, definitionId: gameplayId + ".v1", ...fields };
  const print = { gameplayId, printId, setCode: "SET", collectorNumber: "SV-P" };
  write(path, await formatted(path, { prints: [print], revisions: [{ definition }] }));
  return path;
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "opd-silver-"));
  source = join(root, "source");
  silver = join(root, "silver-cards.sqlite3");
  fixture(`
    PRAGMA user_version=2;
    CREATE TABLE silver_meta(key TEXT PRIMARY KEY, value TEXT);
    INSERT INTO silver_meta VALUES ('schemaVersion','2');
    CREATE TABLE silver_identities(
      canonical_id TEXT PRIMARY KEY, is_provisional INTEGER, legacy_opd_id TEXT,
      category TEXT, subtype TEXT, stage TEXT, hp INTEGER, attribute INTEGER, retreat INTEGER,
      weakness_json TEXT, resistance_json TEXT, rule_tags_json TEXT
    );
    CREATE TABLE silver_legacy_opd_aliases(legacy_opd_id TEXT PRIMARY KEY, canonical_id TEXT);
    CREATE TABLE silver_locale_variants(
      canonical_id TEXT, locale TEXT, canonical_name TEXT, canonical_body TEXT, slots_json TEXT
    );
    CREATE TABLE silver_prints(
      canonical_id TEXT, locale TEXT, source_print_id INTEGER, print_uid TEXT, set_code TEXT,
      collector_number TEXT, regulation_mark TEXT, yoren_code TEXT,
      raw_text TEXT, raw_slots_json TEXT, source_row_sha256 TEXT
    );
    CREATE TABLE silver_mirrors AS SELECT * FROM silver_prints WHERE 0;
    INSERT INTO silver_identities VALUES
      ('GC-000001',0,'T1','trainer','supporter',NULL,NULL,NULL,NULL,'null','null','[]');
    INSERT INTO silver_locale_variants VALUES
      ('GC-000001','zh-CN','研究员','${body}','{"abilities":[],"attacks":[],"skills":[]}');
    INSERT INTO silver_prints VALUES
      ('GC-000001','zh-CN',1,'cn:1','SET','SV-P','G','T1','${body}','{}','${rowHash}'),
      ('GC-000001','zh-CN',2,'cn:2','SET','SV-P','G','OTHER','${raw}','{}','${rowHash}'),
      ('GC-000001','zh-CN',3,'cn:3','OLD','001','F','T1','${body}','{}','${rowHash}'),
      ('GC-000001','en',NULL,'en:sv9-045','EN','002','G','T1','Draw two cards.','{}','${rowHash}');
    INSERT INTO silver_mirrors VALUES
      ('GC-000001','zh-CN',5,'cn:5','SET','003','G','T1','${body}','{}','${rowHash}');
  `);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("Silver isolates the requested locale and marks, including lookups via an alias", () => {
  fixture(`
    INSERT INTO silver_legacy_opd_aliases VALUES ('T1.9','GC-000001');
    INSERT INTO silver_locale_variants
      SELECT canonical_id,'en','Researcher','Draw two cards.',slots_json FROM silver_locale_variants;
  `);
  const index = readSilver({ silver, locale: "en", regs: "F,G" });
  const primary = index.resolve("T1");
  expect(primary).toBe(index.resolve("T1.9"));
  expect(primary).toBe(index.resolve("GC-000001"));
  expect(primary).toBe(index.identities.get("GC-000001"));
  expect(primary.name).toBe("Researcher");
  expect(primary.prints.map((p) => p.id)).toEqual(["en:sv9-045"]);
  expect(
    readSilver({ silver, regs: "F" })
      .resolve("T1")
      .prints.map((p) => p.id),
  ).toEqual(["cn:3"]);
  const missing = join(root, "missing.sqlite3");
  expect(() => readSilver({ silver: missing })).toThrow();
  expect(existsSync(missing)).toBe(false);
});

test("Silver appends only the selected representative using GC, retaining raw U+200C and revision bytes", async () => {
  const file = await shard("GC-000001", "cn:1");
  const before = readFileSync(file, "utf8");
  const hash = () => createHash("sha256").update(readFileSync(silver)).digest("hex");
  const digest = hash();
  const preview = await run("reprints", "--regs", "G", "--dry-run");
  expect(preview).toMatchObject({
    silver_sha256: digest,
    mode: "dry-run",
    new_prints: 1,
    affected_cards: 1,
    alias_shards_detected: [],
    items: [
      {
        gameplayId: "GC-000001",
        canonical_id: "GC-000001",
        printId: "cn:2",
        source_row_sha256: rowHash,
      },
    ],
  });
  expect(readFileSync(file, "utf8")).toBe(before);
  const applied = await run("reprints", "--regs", "G", "--apply");
  expect(applied).toEqual({ ...preview, mode: "apply" });
  expect(read(file).prints).toEqual([
    JSON.parse(before).prints[0],
    {
      gameplayId: "GC-000001",
      printId: "cn:2",
      setCode: "SET",
      collectorNumber: "SV-P",
      text: raw,
    },
  ]);
  expect(readFileSync(file, "utf8").split('"revisions":')[1]).toBe(before.split('"revisions":')[1]);
  expect((await run("reprints", "--apply")).new_prints).toBe(0);
  expect(hash()).toBe(digest);
});

test("only a permanent, reviewed GC can receive a reprint even when a provisional ID has a legacy key", async () => {
  fixture(`
    UPDATE silver_identities SET canonical_id='PROV-123456abcdef', is_provisional=1;
    UPDATE silver_locale_variants SET canonical_id='PROV-123456abcdef';
    UPDATE silver_prints SET canonical_id='PROV-123456abcdef';
  `);
  const file = await shard("T1", "cn:1");
  const before = readFileSync(file);
  const result = await run("reprints", "--apply");
  expect(result.new_prints).toBe(0);
  expect(result.skipped).toContainEqual(
    expect.objectContaining({ gameplayId: "T1", reason: "provisional_identity" }),
  );
  expect(readFileSync(file)).toEqual(before);
});

test("an alias reports its owner, existing alias prints stay put and only the primary receives new prints", async () => {
  fixture(`
    INSERT INTO silver_legacy_opd_aliases VALUES ('T1.7','GC-000001');
    INSERT INTO silver_prints SELECT canonical_id,locale,7,'cn:7',set_code,'007','G',yoren_code,raw_text,
      raw_slots_json,source_row_sha256 FROM silver_prints WHERE source_print_id=2;
  `);
  const alias = await shard("T1.7", "cn:7");
  const before = readFileSync(alias);
  expect((await run("reprints", "--apply")).new_prints).toBe(0);
  const primary = await shard("T1", "cn:1");
  const report = await run("reprints", "--apply");
  expect(report.alias_shards_detected).toEqual([
    { gameplayId: "T1.7", primary: "T1", canonical_id: "GC-000001" },
  ]);
  expect(readFileSync(alias)).toEqual(before);
  expect(read(primary).prints.map((p) => p.printId)).toEqual(["cn:1", "cn:2"]);
  fixture("INSERT INTO silver_legacy_opd_aliases VALUES ('T1','GC-000001')");
  await expect(run("reprints", "--apply")).rejects.toThrow(/ambiguous/);
});

test.each([
  ["PRAGMA user_version=1", "user_version"],
  ["UPDATE silver_meta SET value='1'", "schemaVersion"],
  ["DROP TABLE silver_mirrors", "silver_mirrors"],
  ["DROP TABLE silver_legacy_opd_aliases", "silver_legacy_opd_aliases"],
  ["UPDATE silver_prints SET source_row_sha256='bad' WHERE source_print_id=2", "source_row_sha256"],
  [
    "INSERT INTO silver_prints SELECT * FROM silver_prints WHERE source_print_id=2",
    "Duplicate Silver print",
  ],
  ["DELETE FROM silver_locale_variants", "locale variant"],
  ["UPDATE silver_identities SET canonical_id='PROV-123456abcdef'", "permanent identity"],
])("invalid Silver contract stops before apply: %s", async (sql, error) => {
  fixture(sql);
  const path = await shard("T1", "cn:1");
  const before = readFileSync(path);
  await expect(run("reprints", "--apply")).rejects.toThrow(error);
  expect(readFileSync(path)).toEqual(before);
});

test("Silver selection and report paths are guarded before apply", async () => {
  const file = await shard("T1", "cn:1");
  await expect(run("reprints", "--db", silver)).rejects.toThrow(/--silver or --db/);
  await expect(run("reprints", "--apply", "--out-report", silver)).rejects.toThrow(/SQLite/);
  await expect(run("reprints", "--apply", "--out-report", file)).rejects.toThrow(/source content/);
  expect((await run("reprints", "--exclude-gids", "T1")).new_prints).toBe(0);
  expect((await run("reprints", "--gids", "T2")).new_prints).toBe(0);
  expect(
    (await run("reprints", "--gids", "T1", "--regs", "F")).items.map((p) => p.printId),
  ).toEqual(["cn:3"]);
  expect(read(file).prints).toHaveLength(1);
});

const pokemon = {
  name: "试验龙",
  category: "pokemon",
  basic: true,
  stage: "basic",
  hp: 70,
  attribute: 1,
  retreat: 1,
  weakness: { attribute: 2, factor: 2 },
  resistance: { attribute: 6, amount: 30 },
  abilities: [{ id: "F1", name: "引擎" }],
  attacks: [{ id: "E1", name: "投掷", cost: [1], damage: 0, preDamageCount: { step: 0, per: 50 } }],
};
function seedPokemon() {
  fixture(`
    INSERT INTO silver_identities VALUES
      ('GC-000002',0,'P1.6','pokemon',NULL,'basic',70,1,1,
        '{"attribute":2,"formula":"×2"}','{"attribute":6,"formula":"-30"}','[]');
    INSERT INTO silver_locale_variants VALUES
      ('GC-000002','zh-CN','试验龙','',
        '{"abilities":[{"name":"引擎","text":"特性正文"}],"attacks":[{"name":"投掷","costSequence":[1],"baseDamage":50,"damageModifier":"×","text":"招式正文"}],"skills":[]}');
    INSERT INTO silver_prints VALUES
      ('GC-000002','zh-CN',8,'cn:8','SET','008','J','P1',NULL,
        '{"abilityItemList":[{"abilityText":"招式 正文"}],"cardFeatureItemList":[{"featureName":"错名","featureDesc":"特性 正文"}]}','${rowHash}');
  `);
}

test("canonical slots control structure, print slots retain the raw display text under existing slot IDs", async () => {
  seedPokemon();
  const file = await shard("P1.6", "cn:6", pokemon);
  const before = readFileSync(file, "utf8");
  const result = await reprints({ source, silver, regs: "J", apply: true });
  expect(result.skipped).toEqual([]);
  expect(read(file).prints[1]).toMatchObject({
    gameplayId: "P1.6",
    printId: "cn:8",
    slotText: { F1: "特性 正文", E1: "招式 正文" },
  });
  expect(readFileSync(file, "utf8").split('"revisions":')[1]).toBe(before.split('"revisions":')[1]);
});

test("a VSTAR power keeps the raw skill description in its actual ability slot", async () => {
  seedPokemon();
  fixture(`
    UPDATE silver_identities SET stage='v_evolution',rule_tags_json='["v","vstar"]' WHERE legacy_opd_id='P1.6';
    UPDATE silver_locale_variants SET slots_json=json_set(slots_json,'$.abilities',json('[]'),
      '$.skills',json('[{"kind":"ability","name":"引擎","text":"特性正文","related":"vstar"}]'))
      WHERE canonical_id='GC-000002';
    UPDATE silver_prints SET raw_slots_json='{"abilityItemList":[{"abilityText":"招式 正文"}],
      "skills":[{"desc":"印刷版特性"}]}' WHERE source_print_id=8;
  `);
  const file = await shard("P1.6", "cn:6", { ...pokemon, basic: false, stage: "vstar" });
  await reprints({ source, silver, regs: "J", apply: true });
  expect(read(file).prints[1].slotText).toEqual({ F1: "印刷版特性", E1: "招式 正文" });
});

test("Silver flags a missing cost sequence instead of treating it as a free attack", async () => {
  seedPokemon();
  fixture(`UPDATE silver_locale_variants SET slots_json=json_set(slots_json,'$.attacks[0].costSequence',NULL)
    WHERE canonical_id='GC-000002'`);
  await shard("P1.6", "cn:6", pokemon);
  const report = await reprints({ source, silver, regs: "J" });
  expect(report.items).toMatchObject([{ printId: "cn:8", unchecked_costs: ["投掷"] }]);
});

test.each([
  { hp: 80 },
  { stage: "stage1", basic: false },
  { attribute: 7 },
  { retreat: 0 },
  { weakness: null },
  { resistance: null },
  { attacks: [] },
  { abilities: [] },
  { category: "trainer" },
  { name: "其他" },
])("a GC link cannot override mismatched structural facts %j", async (edits) => {
  seedPokemon();
  const file = await shard("P1.6", "cn:6", { ...pokemon, ...edits });
  const result = await reprints({ source, silver, regs: "J", apply: true });
  expect(result.skipped).toMatchObject([{ gameplayId: "P1.6", printId: "cn:8" }]);
  expect(read(file).prints).toHaveLength(1);
});
test("Silver requires matching subtype and exactly one revision before any append", async () => {
  const path = await shard("T1", "cn:1", { ...trainer, subtype: "item" });
  expect((await reprints({ source, silver })).skipped[0].reason).toBe("trainer_subtype");
  const data = read(await shard("T1", "cn:1"));
  data.revisions.push({ definition: { ...data.revisions[0].definition, definitionId: "T1.v2" } });
  write(path, await formatted(path, data));
  const result = await reprints({ source, silver, apply: true });
  expect(result.skipped[0].reason).toBe("ambiguous_revision");
  expect(read(path).prints).toHaveLength(1);
});

function newGameplay() {
  fixture(`
    INSERT INTO silver_identities VALUES
      ('PROV-123456abcdef',1,NULL,'pokemon',NULL,'basic',60,11,1,'null','null','[]');
    INSERT INTO silver_locale_variants VALUES
      ('PROV-123456abcdef','zh-CN','试验鸟','',
        '{"abilities":[],"attacks":[{"name":"撞击","costSequence":[11],"baseDamage":20,"damageModifier":null,"text":""}],"skills":[]}');
    INSERT INTO silver_prints VALUES
      ('PROV-123456abcdef','zh-CN',11,'cn:11','SET','011','J','P2',NULL,
      '{"abilityItemList":[{"abilityText":"none"}]}','${rowHash}'),
      ('PROV-123456abcdef','zh-CN',12,'cn:12','SET','012','J','P2b',NULL,
      '{"abilityItemList":[{"abilityText":"none"}]}','${rowHash}');
  `);
}
test("cluster queues unimplemented provisionals by Silver identity and recognizes already implemented aliases", async () => {
  newGameplay();
  fixture("INSERT INTO silver_legacy_opd_aliases VALUES ('T1.7','GC-000001')");
  await shard("T1.7", "cn:7");
  const out = join(root, "plan.json");
  const report = await run("cluster", "--regs", "G,J", "--out", out, "--split-workers", "2");
  expect(report.total).toBe(1);
  expect(read(out).groups.bucket_vanilla_pokemon).toMatchObject([
    { name: "试验鸟", printIds: ["cn:11", "cn:12"], gameplayIds: ["P2", "P2b"], provisional: true },
  ]);
  expect(read(join(root, "worker-a.json")).items[0].printId).toBe("cn:11");
  await expect(run("cluster", "--out", silver)).rejects.toThrow(/SQLite/);
  await expect(run("cluster", "--db", silver, "--out", out)).rejects.toThrow(/--silver or --db/);
});

test("scaffold accepts a Silver worker list but keeps a provisional gameplay manual and outside content", async () => {
  newGameplay();
  await shard("T1", "cn:1");
  const out = join(root, "drafts");
  await run("cluster", "--out", join(root, "plan.json"), "--regs", "J", "--split-workers", "2");
  const args = ["--manifest", join(root, "worker-a.json"), "--out", out, "--write"];
  const result = await run("scaffold", ...args);
  expect(result.manual).toEqual(["cn:11"]);
  const draft = read(join(out, "P2.manual.json"));
  expect(draft.TODO_MANUAL).toContain("unreviewed Silver identity");
  expect(draft.draft.revisions[0].definition).toMatchObject({
    gameplayId: "P2",
    hp: 60,
    attacks: [{ name: "撞击", cost: [11], damage: 20 }],
  });
  expect(JSON.stringify(draft)).not.toContain("PROV-");
  await expect(
    run("scaffold", "--ids", "cn:11", "--out", join(source, "cards"), "--write"),
  ).rejects.toThrow(/source content/);
  await expect(run("scaffold", "--ids", "cn:5")).rejects.toThrow(/Missing print/);
  await expect(run("scaffold", "--ids", "cn:1", "--db", silver)).rejects.toThrow(
    /--silver or --db/,
  );
});

test("basic energy requires a matching subtype, attribute and no extra slots", async () => {
  fixture(`
    UPDATE silver_identities SET category='energy',subtype='basic',attribute=6;
    UPDATE silver_locale_variants SET canonical_name='试验能量',canonical_body='';
    UPDATE silver_prints SET raw_text=NULL;
  `);
  const energy = { name: "试验能量", category: "energy", basic: true, provides: [6] };
  const preview = () => reprints({ source, silver });
  await shard("T1", "cn:1", { ...energy, basic: false });
  expect((await preview()).skipped[0].reason).toBe("energy_subtype");
  await shard("T1", "cn:1", { ...energy, provides: [3] });
  expect((await preview()).skipped[0].reason).toBe("attribute");
  await shard("T1", "cn:1", energy);
  expect((await preview()).new_prints).toBe(1);
  fixture(
    `UPDATE silver_locale_variants SET slots_json='{"abilities":[{"name":"额外","text":"正文"}],"attacks":[],"skills":[]}'`,
  );
  expect((await preview()).skipped[0].reason).toBe("energy_slots");
});

test("preflight refuses the whole batch if a later shard would reformat revision bytes", async () => {
  seedPokemon();
  const first = await shard("P1.6", "cn:6", pokemon);
  const before = readFileSync(first);
  const second = await shard("T1", "cn:1");
  const changed = readFileSync(second, "utf8").replace('"revisions": [', '"revisions":   [');
  write(second, changed);
  await expect(reprints({ source, silver, regs: "G,J", apply: true })).rejects.toThrow(
    /non-print changes/,
  );
  expect(readFileSync(first)).toEqual(before);
  expect(readFileSync(second, "utf8")).toEqual(changed);
});

test("a provisional record with no source family cannot create a bogus shard filename", async () => {
  newGameplay();
  fixture("UPDATE silver_prints SET yoren_code=NULL WHERE source_print_id=11");
  await shard("T1", "cn:1");
  await expect(run("scaffold", "--ids", "cn:11")).rejects.toThrow(/Unsafe source identity/);
});

test("an explicit Silver hold affects only the requested print IDs, never the whole identity", async () => {
  const file = await shard("T1", "cn:1");
  const report = await run("reprints", "--regs", "G,F", "--exclude-prints", "cn:2", "--apply");
  expect(report.items.map((p) => p.printId)).toEqual(["cn:3"]);
  expect(report.skipped).toMatchObject([{ printId: "cn:2", reason: "excluded_print" }]);
  expect(read(file).prints.map((p) => p.printId)).toEqual(["cn:1", "cn:3"]);
  expect((await run("reprints", "--dry-run")).items.map((p) => p.printId)).toEqual(["cn:2"]);
  await expect(run("reprints", "--exclude-prints", "cn:2,abc", "--apply")).rejects.toThrow(
    /Invalid --exclude-prints/,
  );
  expect(read(file).prints.map((p) => p.printId)).toEqual(["cn:1", "cn:3"]);
});

test("permanent Silver identity, not the printed family code, owns cluster and authored draft", async () => {
  seedPokemon();
  await shard("GC-000001", "cn:1");
  fixture("UPDATE silver_prints SET yoren_code=NULL WHERE canonical_id='GC-000002'");
  const out = join(root, "canonical-plan.json");
  await run("cluster", "--regs", "J", "--out", out);
  const items = Object.values(read(out).groups).flat();
  expect(items).toEqual([
    expect.objectContaining({ gameplayId: "GC-000002", gameplayIds: ["GC-000002"] }),
  ]);
  const { candidates } = await run("scaffold", "--ids", "cn:8", "--out", join(root, "drafts"));
  const [entry] = candidates;
  const draft = entry.data.draft ?? entry.data;
  expect(entry.path).toMatch(/GC-000002(?:\.manual)?\.json$/u);
  expect(draft.prints[0].gameplayId).toBe("GC-000002");
  expect(draft.revisions[0].definition).toMatchObject({
    gameplayId: "GC-000002",
    definitionId: "GC-000002.v1",
  });
});

test("when both official and legacy owners exist, only the permanent shard receives new prints", async () => {
  const old = await shard("T1", "cn:1");
  const canonical = await shard("GC-000001", "cn:3");
  const before = readFileSync(old);
  const result = await run("reprints", "--apply");
  expect(result.alias_shards_detected).toEqual([
    { gameplayId: "T1", primary: "GC-000001", canonical_id: "GC-000001" },
  ]);
  expect(result.items.map((item) => item.gameplayId)).toEqual(["GC-000001"]);
  expect(read(canonical).prints.map((p) => p.printId)).toContain("cn:2");
  expect(readFileSync(old)).toEqual(before);
});

test("English-first preview remains en:sv9-045 through shard compilation and art resolution", async () => {
  fixture(
    "INSERT INTO silver_locale_variants SELECT canonical_id,'en','Researcher','Draw two cards.',slots_json FROM silver_locale_variants WHERE locale='zh-CN'",
  );
  const { canonicalId, prints } = readSilver({ silver, locale: "en" }).resolve("GC-000001");
  const { buildPackage, readPackage } = await import("../packages/cards/dist/index.js");
  const { parsePrintArtPath, formatPrintArtUrl } =
    await import("../packages/cards/dist/print-id.js");
  const uid = prints[0].id;
  expect(uid).toBe("en:sv9-045");
  const path = await shard(canonicalId, uid, {
    ...trainer,
    name: "Researcher",
    requires: "hand_or_deck",
    effect: [{ kind: "draw_cards", count: 2 }],
  });
  const payload = read(path);
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const compiled = buildPackage(
    {
      ...payload,
      version: "english-preview",
      formats: [
        {
          id: "standard",
          name: "Standard",
          playablePrintIds: [uid],
          effectiveDefinitions: [{ gameplayId: canonicalId, definitionId: canonicalId + ".v1" }],
          unresolvedCombinations: [],
        },
      ],
      presets: [],
    },
    hash,
  );
  expect(readPackage(compiled, hash).profiles.standard.content.prints[uid].printId).toBe(uid);
  expect(parsePrintArtPath(uid)).toEqual({ locale: "en", slug: "sv9-045" });
  expect(formatPrintArtUrl("/card-art/webp", uid)).toBe("/card-art/webp/en/sv9-045.webp");
});
