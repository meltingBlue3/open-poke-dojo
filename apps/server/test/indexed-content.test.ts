import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  renameSync,
  symlinkSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { buildPackage, expandDeck } from "@open-poke-dojo/cards";
import { createHash } from "node:crypto";
import { createDeckListParser, resolveDeckList } from "@open-poke-dojo/cards/client";
import { createDatabase } from "@open-poke-dojo/database";
import { materialize, validateDeckForFormat } from "@open-poke-dojo/rules";
import { buildIndexedPackage } from "../../../tools/card-content/src/indexed-build.js";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { checkLock } from "../../../tools/card-content/src/authoring-lock.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { createDojoServer } from "../src/app.js";
import { createBrowseCatalog } from "../src/catalog/browse.js";
import { knownPrint, packageProvider, requireProfile } from "../src/content.js";
import { configuredContent, openIndexedProvider } from "../src/indexed-content.js";
import { api, seedDeck } from "./helpers.js";
import { play } from "./mirror.js";

const release = (id: string) =>
  readFileSync(new URL(`../../../content/packages/${id}.json`, import.meta.url));
let bytes: Uint8Array;
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
let temp: string, currentPath: string, fixturePath: string;
let fixtureBytes: Uint8Array;
beforeAll(() => {
  temp = mkdtempSync(join(tmpdir(), "opd-indexed-test-"));
  currentPath = join(temp, "current", "manifest.json");
  // M2.2 / ADR 0011: the source lock, not a tracked release JSON, is the current authority.
  const source = fileURLToPath(new URL("../../../content/source", import.meta.url));
  const derived = deriveMembership(authoringInput(source), false);
  checkLock(source, derived.lock);
  bytes = buildPackage(derived.body, hash);
  buildIndexedPackage(derived.body, join(temp, "current"));
  // Same physical artwork, different rules; empty revision face clears printed text.
  const raw = JSON.parse(release("sample-1").toString());
  delete raw.schemaVersion;
  delete raw.sha256;
  const modern = raw.formats[0],
    older = structuredClone(modern);
  older.id = "era-older";
  older.name = "旧版";
  older.unresolvedCombinations = [["D0033", "T0297.old"]];
  const oldDef = structuredClone(
    raw.revisions.find(
      (r: { definition: { gameplayId: string } }) => r.definition.gameplayId === "ball",
    ),
  );
  const modernDef = raw.revisions.find(
    (r: { definition: { gameplayId: string } }) => r.definition.gameplayId === "ball",
  );
  modernDef.face = { text: "现代检索文本" };
  oldDef.definition.definitionId = "T0297.old";
  oldDef.definition.name = "旧版高级球";
  oldDef.face = {};
  raw.revisions.push(oldDef);
  older.effectiveDefinitions.find(
    (b: { gameplayId: string }) => b.gameplayId === "ball",
  ).definitionId = oldDef.definition.definitionId;
  raw.prints.push({
    printId: 9901,
    gameplayId: "ball",
    setCode: "OLD",
    collectorNumber: "007",
    productAliases: ["OLDER"],
  });
  older.playablePrintIds.push(9901);
  raw.formats.push(older);
  raw.version = "indexed-two-era";
  raw.presets.push({ ...raw.presets[0], id: "older-plain", format: older.id });
  fixtureBytes = buildPackage(raw, hash);
  fixturePath = join(temp, "fixture", "manifest.json");
  buildIndexedPackage(raw, join(temp, "fixture"));
});
afterAll(() => {
  if (temp) rmSync(temp, { recursive: true, force: true });
});

test("all locked release formats and presets retain v2 membership, identity, import resolution and frozen battle material", () => {
  const baseline = packageProvider(bytes),
    indexed = openIndexedProvider(currentPath);
  try {
    expect(indexed.catalog).toEqual(baseline.catalog);
    expect(indexed.digest).toBe(baseline.digest);
    expect(indexed.presets).toEqual(baseline.presets);
    expect(indexed.catalog.formats.length).toBeGreaterThanOrEqual(5);
    expect(indexed.presets.length).toBeGreaterThanOrEqual(11);
    const aBrowse = createBrowseCatalog(baseline),
      bBrowse = createBrowseCatalog(indexed);
    expect(bBrowse.manifest).toEqual(aBrowse.manifest);
    const everyId = Array.from(
      new Set(
        Object.values(baseline.profiles).flatMap((p) => Object.keys(p.content.prints).map(Number)),
      ),
    );
    for (const format of indexed.catalog.formats) {
      const a = baseline.profiles[format]!,
        b = requireProfile(indexed, format);
      const admitted = b.membership();
      expect(b.rules).toEqual(a.rules);
      for (const id of everyId) {
        const ok = Object.hasOwn(a.content.prints, id);
        expect(b.hasPrint(id)).toBe(ok);
        expect(admitted(id)).toBe(ok);
        expect(b.face(id)).toEqual(a.face!(id));
        expect(knownPrint(indexed, id)).toBe(true);
      }
      expect(knownPrint(indexed, 9999999)).toBe(false);
      for (const availability of ["all", "catalog_only", "playable"]) {
        const query = { availability, limit: "64" };
        let ap = aBrowse.page(format, query),
          bp = bBrowse.page(format, query);
        expect(bp).toEqual(ap);
        while (ap.nextCursor) {
          ap = aBrowse.page(format, { ...query, cursor: ap.nextCursor });
          bp = bBrowse.page(format, { ...query, cursor: bp.nextCursor });
          expect(bp).toEqual(ap);
        }
      }
      const parse = createDeckListParser(Object.values(a.catalog), format);
      const presets = baseline.presets.filter((p) => p.format === format);
      for (const left of presets) {
        const list = left.cards
          .map((c) => {
            const face = a.face!(c.printId)!;
            return `${c.count} ${face.name} ${face.setCode} ${face.collectorNumber}`;
          })
          .join("\n");
        // A printed collector number can contain a space. Match existing text-list
        // successes AND refusals rather than treating a fabricated paste as official.
        for (const line of list.split("\n")) {
          const result = (read: () => unknown) => {
            try {
              return read();
            } catch (error) {
              if (!(error instanceof Error)) throw error;
              return { reason: error.message };
            }
          };
          expect(result(() => resolveDeckList(line, b.named!))).toEqual(result(() => parse(line)));
        }
        expect(
          validateDeckForFormat(
            left.cards,
            b.contentFor(left.cards.map((c) => c.printId)),
            b.rules,
            format,
          ),
        ).toEqual(validateDeckForFormat(left.cards, a.content, a.rules, format));
        for (const right of presets) {
          const rosters = { A: expandDeck(left.cards), B: expandDeck(right.cards) };
          const ids = new Set([...rosters.A, ...rosters.B]);
          const slice = b.contentFor(ids);
          expect(Object.keys(slice.prints).length).toBe(ids.size);
          expect(materialize(slice, b.rules, rosters)).toEqual(
            materialize(a.content, a.rules, rosters),
          );
        }
      }
    }
  } finally {
    indexed.close();
  }
});

test("missing, damaged, oversized, mixed or misnamed releases stop startup; a failed startup closes its file", async () => {
  const dir = join(temp, "bad");
  mkdirSync(dir);
  const file = join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(currentPath, "utf8"));
  writeFileSync(file, JSON.stringify(manifest));
  expect(() => configuredContent(file)).toThrow();
  writeFileSync(join(dir, manifest.artifactFile), "wrong");
  expect(() => configuredContent(file)).toThrow("PACKAGE_ARTIFACT_MISMATCH");
  copyFileSync(join(temp, "current", manifest.artifactFile), join(dir, manifest.artifactFile));
  for (const override of [
    { version: "different" },
    { packageSha256: "0".repeat(64) },
    { schemaVersion: 5 },
    { artifactFile: "../current/" + manifest.artifactFile },
  ]) {
    writeFileSync(file, JSON.stringify({ ...manifest, ...override }));
    expect(() => configuredContent(file)).toThrow();
  }
  writeFileSync(file, Buffer.alloc(8193));
  expect(() => configuredContent(file)).toThrow("PACKAGE_FILE_LIMIT");
  writeFileSync(file, JSON.stringify(manifest));
  if (process.platform !== "win32") {
    rmSync(join(dir, manifest.artifactFile));
    symlinkSync(join(temp, "current", manifest.artifactFile), join(dir, manifest.artifactFile));
    expect(() => configuredContent(file)).toThrow();
  }
  const p = openIndexedProvider(currentPath);
  await expect(createDojoServer({ provider: p, browseIndex: Buffer.from("{}") })).rejects.toThrow();
  expect(() => p.indexed.known(1)).toThrow();
  expect(() => p.close()).not.toThrow();
});

test("a correctly hashed but incompatible SQLite artifact is rejected before being served", () => {
  const manifest = JSON.parse(readFileSync(currentPath, "utf8"));
  const cases = [
    { sql: "PRAGMA user_version=7", reason: "PACKAGE_SCHEMA_MISMATCH" },
    { sql: "INSERT INTO metadata SELECT * FROM metadata", reason: "PACKAGE_METADATA_MISMATCH" },
    { sql: "PRAGMA foreign_keys=OFF; DROP TABLE summaries", reason: "no such table" },
  ];
  for (const [index, { sql, reason }] of cases.entries()) {
    const dir = join(temp, "invalid-schema-" + index);
    mkdirSync(dir);
    const staged = join(dir, "staged.sqlite");
    copyFileSync(join(temp, "current", manifest.artifactFile), staged);
    const db = new DatabaseSync(staged);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
    const artifactSha256 = hash(readFileSync(staged));
    const artifactFile = artifactSha256 + ".sqlite";
    renameSync(staged, join(dir, artifactFile));
    const file = join(dir, "manifest.json");
    writeFileSync(file, JSON.stringify({ ...manifest, artifactSha256, artifactFile }));
    expect(() => configuredContent(file)).toThrow(reason);
  }
});

test("an explicit historical v2 JSON release remains readable and never falls back to verification", () => {
  const file = join(temp, "sample-1.json");
  writeFileSync(file, release("sample-1"));
  expect(configuredContent(file)).toMatchObject({
    catalog: { catalogNamespace: "package", contentVersion: "sample-1" },
  });
  writeFileSync(file, "{}");
  expect(() => configuredContent(file)).toThrow();
});

test("era selected faces, catalog-only denial and pair blocks survive indexing; restart uses the frozen opening", async () => {
  const pkg = packageProvider(fixtureBytes),
    provider = openIndexedProvider(fixturePath);
  const db = await createDatabase();
  let server = await createDojoServer({
    db,
    provider,
    nextMatchSeed: () => 425,
    browseIndex: Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        sourceSnapshotId: "fixture",
        prints: [
          {
            printId: 9999,
            name: "旧版高级球",
            category: "trainer",
            attribute: null,
            setCode: "OLD",
            collectorNumber: "007",
            mark: null,
          },
        ],
      }),
    ),
  });
  try {
    const pub = api(server),
      token = (await pub("auth/guest", {}, "POST", 201)).token,
      owner = api(server, token);
    const scope = { catalogNamespace: "package", contentVersion: provider.catalog.contentVersion };
    const then = requireProfile(provider, "era-older"),
      now = requireProfile(provider, "standard");
    expect(now.face(881)).toMatchObject({ trainerText: "现代检索文本" });
    expect(then.face(881)).toMatchObject({ trainerText: "旧版高级球" });
    expect(then.face(9901)).toEqual(pkg.profiles["era-older"]!.face!(9901));
    expect(now.face(9901)).toBeUndefined();
    const old = await pub("catalog/formats/era-older/lookup?ids=881,9901,9999");
    expect(Object.keys(old.cards)).toEqual(["881", "9901"]);
    expect(JSON.stringify(old)).not.toMatch(/definitionId|unresolvedCombinations|"effect"/);
    expect(await pub("catalog/formats/era-older/prints?availability=catalog_only")).toMatchObject({
      rows: [{ printId: 9999, availability: "catalog_only" }],
    });
    expect(
      (await owner("decks/import", { code: "1 旧版高级球 OLDER 007", format: "era-older" })).cards,
    ).toEqual([{ printId: 9901, count: 1 }]);
    await owner(
      "decks/import",
      { code: "1 旧版高级球 OLDER 007", format: "standard" },
      "POST",
      400,
    );
    expect(
      await owner("decks/validate", {
        cards: [
          { printId: 9999, count: 1 },
          { printId: 9901, count: 1 },
        ],
        format: "standard",
      }),
    ).toMatchObject({ missingCards: [9999], formatViolations: [9901], legal: false });
    await owner(
      "decks",
      { name: "catalog-only draft", cards: [{ printId: 9999, count: 1 }], format: "era-older" },
      "POST",
      400,
    );
    const plain = provider.presets.find((p) => p.id === "older-plain")!,
      ball = provider.presets.find((p) => p.id === "sample-ball")!;
    const normal = await seedDeck(owner, plain),
      blocked = await seedDeck(owner, { ...ball, format: plain.format });
    const pick = { deckId: normal.id, revision: 1 },
      body = { ...scope, format: plain.format, A: pick, B: pick };
    await owner(
      "matches/mirror",
      { ...body, B: { deckId: blocked.id, revision: 1 }, requestId: "blocked" },
      "POST",
      409,
    );
    expect(await server.coordinator.repo.listAllActiveMatches()).toHaveLength(0);
    const { matchId } = await owner("matches/mirror", { ...body, requestId: "plain" }, "POST", 201);
    const frozen = (await server.coordinator.repo.getMatchRecord(matchId))!.openingSnapshot;
    const oracle = pkg.profiles[plain.format]!,
      roster = expandDeck(plain.cards);
    const expected = materialize(oracle.content, oracle.rules, { A: roster, B: roster })!;
    expect(frozen.config.content).toEqual(expected.content);
    expect(frozen.config.rules).toEqual(expected.rules);
    expect(frozen.faces).toEqual(
      Object.fromEntries(plain.cards.map((c) => [c.printId, oracle.face!(c.printId)])),
    );
    // Persist a real accepted operation, so recovery must replay it from the
    // frozen match content rather than relying on the latest provider or snapshot alone.
    const game = play(server, token, matchId);
    const first = (await game.view("A")).prompt?.kind === "order" ? "A" : "B";
    expect((await game.view(first)).prompt?.kind).toBe("order");
    await game.act(first, { kind: "order", choice: "first" });
    expect((await server.coordinator.repo.getMatchRecord(matchId))!.commitVersion).toBeGreaterThan(
      0,
    );
    const view = await owner("matches/" + matchId + "/view?as=B");
    expect(view.envelope.view.players.A.hand).toBeNull();
    expect(JSON.stringify(view)).not.toMatch(
      /definitionId|openingSnapshot|unresolvedCombinations|intentDigest|"seed"/,
    );
    await server.close();
    expect(() => provider.indexed.known(1)).toThrow();
    renameSync(join(temp, "fixture"), join(temp, "removed-from-release-path"));
    server = await createDojoServer({ db, provider: packageProvider(bytes) });
    const nextOwner = api(server, token);
    const recovered = await nextOwner("matches/" + matchId + "/view?as=B");
    expect(recovered.envelope.view).toEqual(view.envelope.view);
    expect(recovered.faces).toEqual(view.faces);
    await nextOwner("matches/" + matchId + "/concede?as=B", {});
    expect((await nextOwner("matches/" + matchId + "/replay")).result.winner).toBe("A");
  } finally {
    await server.close();
    await db.close();
  }
});

test("startup and browse decode zero rule bodies; first roster slice only decodes its selected revisions", () => {
  const original = JSON.parse;
  const ids: string[] = [];
  const spy = vi
    .spyOn(JSON, "parse")
    .mockImplementation((text: string, reviver?: Parameters<typeof JSON.parse>[1]) => {
      const output = original(text, reviver);
      if (output && typeof output === "object" && Object.hasOwn(output, "definitionId"))
        ids.push(output.definitionId);
      return output;
    });
  let provider: ReturnType<typeof openIndexedProvider> | undefined;
  try {
    provider = openIndexedProvider(currentPath);
    const selected = provider.presets[0]!,
      p = requireProfile(provider, selected.format),
      browse = createBrowseCatalog(provider);
    const page = browse.page(selected.format, { limit: "1" });
    expect(page.rows).toHaveLength(1);
    const first = page.rows[0]!;
    const face = p.named!(first.name.trim().replace(/\s+/gu, " ")).find(
      (f) => f.printId === first.printId,
    )!;
    expect(ids).toEqual([]);
    expect(
      browse.lookup(selected.format, { ids: String(face.printId) }).cards[face.printId]?.name,
    ).toBe(face.name);
    expect(ids).toHaveLength(1);
    ids.length = 0;
    const slice = p.contentFor(selected.cards.map((c) => c.printId));
    expect(ids.sort()).toEqual(
      Object.values(slice.definitions)
        .map((d) => d.definitionId)
        .sort(),
    );
    expect(ids.length).toBeGreaterThan(0);
  } finally {
    spy.mockRestore();
    provider?.close();
  }
});
