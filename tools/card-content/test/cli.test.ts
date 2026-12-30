import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import { sha256 } from "../src/hash.js";
import { runContentCli } from "./process.js";
import { writeApprovedFixture } from "./membership-fixture.js";

const sample = resolve(import.meta.dirname, "../../../content/packages/sample-1.json");
const starter = resolve(import.meta.dirname, "../examples/starter.json");

test("one deterministic Git artifact, check digest and refuse accidental replacement", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-package-"));
  try {
    const args = ["build", "--input", starter, "--out", "pkg.json"];
    const first = await runContentCli(cwd, ...args);
    expect(first.status, first.stderr).toBe(0);
    const bytes = readFileSync(join(cwd, "pkg.json"), "utf8");
    const built = readPackage(Buffer.from(bytes, "utf8"), sha256);
    const frozenSample = readPackage(readFileSync(sample), sha256);
    expect(built.profiles.standard!.content).toEqual({
      ...frozenSample.profiles.standard!.content,
      version: "sample-v4",
    });
    expect(built.presets).toEqual(frozenSample.presets);
    const pkg = JSON.parse(bytes);
    expect(pkg.schemaVersion).toBe(4);
    expect(JSON.parse(first.stdout)).toEqual({ version: "sample-v4", sha256: pkg.sha256 });
    expect(await runContentCli(cwd, ...args)).toEqual(first);
    expect(await runContentCli(cwd, "check", "--input", "pkg.json")).toEqual(first);
    writeFileSync(join(cwd, "pkg.json"), bytes.replace("sample-v4", "sample-2"));
    const check = await runContentCli(cwd, "check", "--input", "pkg.json");
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("PACKAGE_DIGEST_MISMATCH");
    expect((await runContentCli(cwd, ...args)).status).toBe(1);
    expect(readFileSync(join(cwd, "pkg.json"), "utf8")).toContain("sample-2");
    writeFileSync(join(cwd, "bad.json"), '{"prints":[],"prints":[]}');
    expect(
      (await runContentCli(cwd, "build", "--input", "bad.json", "--out", "bad.out")).stderr,
    ).toContain("duplicate key");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("builds one file per gameplay card without a second card index", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-author-"));
  try {
    const { prints, revisions, formats, presets, eligibility, reviewedDefinitions, version } =
      JSON.parse(readFileSync(starter, "utf8"));
    mkdirSync(join(cwd, "cards"));
    const write = (path: string, x: unknown) => writeFileSync(join(cwd, path), JSON.stringify(x));
    for (const [name, rows] of Object.entries({ formats, presets })) {
      mkdirSync(join(cwd, name));
      (rows as unknown[]).forEach((row, i) => write(name + "/" + i + ".json", row));
    }
    mkdirSync(join(cwd, "eligibility"));
    write("release.json", { version });
    write("reviewed-definitions.json", reviewedDefinitions);
    write("eligibility/facts.json", eligibility.facts);
    write("eligibility/policies.json", eligibility.policies);
    for (const [i, revision] of revisions.reverse().entries()) {
      const group = prints.filter(
        (p: { gameplayId: string }) => p.gameplayId === revision.definition.gameplayId,
      );
      writeFileSync(
        join(cwd, "cards", i + ".json"),
        JSON.stringify({ prints: group, revisions: [revision] }),
      );
    }
    const build = () => runContentCli(cwd, "build", "--input", ".", "--out", "pkg.json");
    expect((await build()).stderr).toContain("STALE_AUTHORING_LOCK");
    const refresh = await runContentCli(cwd, "refresh-lock", "--input", ".");
    expect(refresh.status, refresh.stderr).toBe(0);
    const result = await build();
    expect(result.status, result.stderr).toBe(0);
    const built = readPackage(readFileSync(join(cwd, "pkg.json")), sha256);
    const frozenSample = readPackage(readFileSync(sample), sha256);
    expect(built.profiles.standard!.content).toEqual({
      ...frozenSample.profiles.standard!.content,
      version: "sample-v4",
    });
    expect(built.presets).toEqual(frozenSample.presets);
    write("release.json", { version, prints });
    expect((await build()).stderr).toContain("prints");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("plays both seats to a natural result with deterministic replay and no state dump", async () => {
  const play = (...args: string[]) =>
    runContentCli(import.meta.dirname, "play", "--input", sample, ...args);
  const first = await play();
  expect(first.status, first.stderr).toBe(0);
  const { version, sha256, seed, games } = JSON.parse(first.stdout);
  expect({ version, sha256, seed }).toEqual({
    version: "sample-1",
    sha256: JSON.parse(readFileSync(sample, "utf8")).sha256,
    seed: 42,
  });
  expect(games).toEqual(
    [
      ["sample-plain", "sample-ball"],
      ["sample-ball", "sample-plain"],
    ].map(([A, B]) => ({
      A,
      B,
      turns: expect.any(Number),
      commits: expect.any(Number),
      winner: expect.stringMatching(/^[AB]$/u),
      reason: "ordinary",
      replay: "verified",
    })),
  );
  expect(await play("--a", "sample-plain", "--b", "sample-ball", "--seed", "42")).toEqual(first);
  expect((await play("--seed", "4294967296")).status).toBe(1);
  expect((await play("--a", "sample-plain")).status).toBe(1);
  expect((await play("--a", "sample-plain", "--b", "unknown")).status).toBe(1);
});

test("refuses a selected pending combination and still plays an unrelated pair", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-pending-"));
  try {
    const source = JSON.parse(readFileSync(starter, "utf8"));
    source.version = "expanded-test";
    const profile = source.formats[0];
    profile.id = "expanded";
    for (const preset of source.presets) preset.format = profile.id;
    const extra = { gameplayId: "extra", definitionId: "D9999" };
    source.prints.push({ printId: "cn:90070", gameplayId: extra.gameplayId });
    source.revisions.push({
      definition: { ...source.revisions[1].definition, ...extra, name: "验证用基础宝可梦", hp: 80 },
    });
    source.reviewedDefinitions.push(extra.definitionId);
    source.presets.push({
      ...source.presets[0],
      id: "other",
      cards: [
        { printId: "cn:90070", count: 1 },
        { printId: "cn:1", count: 59 },
      ],
    });
    // Neither deck contains both definitions on its own.
    profile.unresolvedCombinations = [["D9999", "T0297.2"]];
    await writeApprovedFixture(cwd, source);
    const built = await runContentCli(cwd, "build", "--input", "source.json", "--out", "pkg.json");
    expect(built.status, built.stderr).toBe(0);
    expect(JSON.parse(built.stdout).blockedPairs).toEqual(["sample-ball/other"]);
    const play = (...args: string[]) => runContentCli(cwd, "play", "--input", "pkg.json", ...args);
    expect((await play()).status).toBe(1);
    const blocked = await play("--a", "sample-ball", "--b", "other");
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain("PAIR_UNAVAILABLE");
    const ok = await play("--a", "other", "--b", "sample-plain", "--seed", "0");
    expect(ok.status, ok.stderr).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({
      seed: 0,
      games: [
        { A: "other", B: "sample-plain" },
        { A: "sample-plain", B: "other" },
      ],
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("multi-format package plays matching era pairs, rejects cross-era pairs and lists WishLab eras offline", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-eras-"));
  try {
    const source = JSON.parse(readFileSync(starter, "utf8"));
    source.version = "multi-era-cli";
    const standard = source.formats[0];
    const era = {
      ...structuredClone(standard),
      id: "era-csv3c",
      name: "无畏太晶 (CSV3C)",
      shortName: "CSV3C 无畏太晶",
      eraId: "CSV3C",
      startsOn: "2025-05-16",
      legalMarks: ["E", "F", "G"],
    };
    source.formats.push(era);
    source.prints.push({ printId: "cn:90071", gameplayId: "eevee" });
    source.presets = [
      {
        id: "std-deck",
        name: "标准预组",
        accentHex: "#529e53",
        format: "standard",
        cards: [
          { printId: "cn:209", count: 1 },
          { printId: "cn:1", count: 59 },
        ],
      },
      {
        id: "era-deck-a",
        name: "CSV3C 预组 A",
        accentHex: "#7952a5",
        format: "era-csv3c",
        cards: [
          { printId: "cn:90071", count: 1 },
          { printId: "cn:1", count: 59 },
        ],
      },
      {
        id: "era-deck-b",
        name: "CSV3C 预组 B",
        accentHex: "#236b74",
        format: "era-csv3c",
        cards: [
          { printId: "cn:90071", count: 1 },
          { printId: "cn:881", count: 2 },
          { printId: "cn:1", count: 57 },
        ],
      },
    ];
    await writeApprovedFixture(cwd, source);
    const built = await runContentCli(
      cwd,
      "build",
      "--input",
      "source.json",
      "--out",
      "multi.json",
    );
    expect(built.status, built.stderr).toBe(0);
    const sameEra = await runContentCli(
      cwd,
      "play",
      "--input",
      "multi.json",
      "--a",
      "era-deck-a",
      "--b",
      "era-deck-b",
      "--seed",
      "7",
    );
    expect(sameEra.status, sameEra.stderr).toBe(0);
    expect(JSON.parse(sameEra.stdout).games).toHaveLength(2);
    const crossEra = await runContentCli(
      cwd,
      "play",
      "--input",
      "multi.json",
      "--a",
      "std-deck",
      "--b",
      "era-deck-b",
    );
    expect(crossEra.status).toBe(1);
    expect(crossEra.stderr).toContain("FORMAT_MISMATCH");

    const dbPath = join(cwd, "wishlab.sqlite3");
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE commodity_parents (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE commodity_products (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL,
        commodity_code TEXT NOT NULL,
        name TEXT NOT NULL,
        sales_date TEXT,
        environment_override INTEGER
      );
      INSERT INTO commodity_parents VALUES (1, '补充包 奇迹启程'), (2, '补充包 无畏太晶'), (3, '宝石包 VOL.6');
      INSERT INTO commodity_products VALUES
        (10, 1, 'CSV2C', '补充包 奇迹启程', '2025-03-21', NULL),
        (11, 2, 'CSV3C', '补充包 无畏太晶', '2025-05-16', NULL),
        (12, 3, 'CBB6C', '宝石包 VOL.6', '2026-08-07', NULL);
    `);
    db.close();
    const listed = await runContentCli(cwd, "list-eras", "--source", dbPath);
    expect(listed.status, listed.stderr).toBe(0);
    const payload = JSON.parse(listed.stdout);
    expect(payload.count).toBe(2);
    expect(payload.eras[1]).toMatchObject({
      identifier: "CSV3C",
      name: "无畏太晶",
      startsOn: "2025-05-16",
      suggestedFormat: { id: "era-csv3c", eraId: "CSV3C" },
    });
    const filtered = await runContentCli(cwd, "list-eras", "--source", dbPath, "--era", "CSV3C");
    expect(filtered.status, filtered.stderr).toBe(0);
    expect(JSON.parse(filtered.stdout).count).toBe(1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
