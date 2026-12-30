import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import type { ResolvedProfile } from "@open-poke-dojo/cards";
import { encodeDeckShare, type CatalogPrintSummary } from "@open-poke-dojo/protocol";
import { createDojoServer } from "../src/app.js";
import { createBrowseCatalog, parseBrowseIndex } from "../src/catalog/browse.js";
import { packageProvider, verificationProvider } from "../src/content.js";
import { api, registerTestUser } from "./helpers.js";
import { sample } from "./sample.js";

const row = (printId: string): CatalogPrintSummary => ({
  printId,
  name: "测试 伊布",
  category: "pokemon",
  attribute: 11,
  setCode: "EX",
  collectorNumber: String(printId),
  mark: null,
});
const bytes = (prints: unknown[], sourceSnapshotId = "synthetic", extra = {}) =>
  Buffer.from(JSON.stringify({ schemaVersion: 2, sourceSnapshotId, prints, ...extra }));
const index = (prints: CatalogPrintSummary[], sourceSnapshotId?: string) =>
  parseBrowseIndex(bytes(prints, sourceSnapshotId));

test("a projection rejects wrong schema, unexpected source fields and duplicate or unsafe identities before startup", async () => {
  for (const input of [
    bytes([]),
    bytes([row("cn:10")], "/private/db"),
    bytes([row("cn:10")], "s", { data: "extra" }),
    bytes([row("cn:10")], "s", { schemaVersion: 1 }),
    bytes([row("cn:10"), row("cn:10")]),
    bytes([{ ...row("cn:10"), gameplayId: "eevee" }]),
    bytes([{ ...row("cn:10"), name: " " }]),
    bytes([{ ...row("cn:10"), printId: 2 ** 53 }]),
    bytes([{ ...row("cn:10"), attribute: 0 }]),
    Buffer.from([255]),
  ])
    expect(() => parseBrowseIndex(input)).toThrow();
  const pkg = packageProvider(
    readFileSync(new URL("../../../content/packages/cn-multi-7.3-d.json", import.meta.url)),
  );
  const p = pkg.profiles.standard!;
  const meta = p.summary!(Object.keys(p.content.prints)[0]!)!;
  expect(meta.printed.setCode).not.toBeNull();
  expect(meta.printed.collectorNumber).not.toBeNull();
  const overlap = { ...row(meta.printId), ...meta.printed, name: "原始卡名" };
  expect(() => createBrowseCatalog(pkg, index([overlap]))).not.toThrow();
  expect(() => createBrowseCatalog(pkg, index([{ ...overlap, setCode: "OTHER" }]))).toThrow(
    "BROWSE_PRINT_IDENTITY_MISMATCH",
  );
  expect(() => createBrowseCatalog(pkg, index([{ ...overlap, collectorNumber: "wrong" }]))).toThrow(
    "BROWSE_PRINT_IDENTITY_MISMATCH",
  );
  // The sample omits both physical identifiers. A made-up display fallback cannot contradict source evidence.
  expect(() =>
    createBrowseCatalog(
      sample(),
      index([{ ...row("cn:209"), setCode: "SOURCE-CODE", collectorNumber: "original-209" }]),
    ),
  ).not.toThrow();
  await expect(
    createDojoServer({
      provider: sample(),
      browseIndex: Buffer.from("{}"),
      get db(): never {
        throw Error("DB_ACCESSED");
      },
    }),
  ).rejects.toThrow("INVALID_BROWSE_INDEX");
});

test("immutable pagination is deterministic across index insertion order and bound to scope, query, limit and source", () => {
  const provider = sample();
  const rows = Array.from({ length: 130 }, (_, i) => row("cn:" + (8000 + i)));
  rows.push({ ...row("cn:7000"), category: "unknown", attribute: null, name: "特殊类别" });
  const browse = createBrowseCatalog(provider, index([...rows].reverse()));
  const q = {
    availability: "all",
    category: "pokemon",
    attributes: "11",
    q: " 测试  ＥＸ ",
    limit: "64",
  };
  const paged = (cursor?: string) =>
    browse.page("standard", { ...q, ...(cursor ? { cursor } : {}) });
  const first = paged(),
    second = paged(first.nextCursor!),
    last = paged(second.nextCursor!);
  expect([first.rows.length, second.rows.length, last.rows.length]).toEqual([64, 64, 2]);
  expect(last.nextCursor).toBeNull();
  expect(first.total).toBe(130);
  const desc = { ...q, sort: "printIdDesc" };
  const newest = browse.page("standard", desc);
  const older = browse.page("standard", { ...desc, cursor: newest.nextCursor });
  expect([newest.rows[0]?.printId, newest.rows.at(-1)?.printId, older.rows[0]?.printId]).toEqual([
    "cn:8129",
    "cn:8066",
    "cn:8065",
  ]);
  expect(() => paged(newest.nextCursor!)).toThrow();
  expect([...first.rows, ...second.rows, ...last.rows].map((r) => r.printId)).toEqual(
    rows.slice(0, 130).map((r) => r.printId),
  );
  expect(createBrowseCatalog(provider, index(rows)).page("standard", q).rows).toEqual(first.rows);
  expect(
    browse.page("standard", { category: "unknown", availability: "catalog_only" }).rows,
  ).toEqual([{ ...rows.at(-1), availability: "catalog_only", eligibility: "unknown" }]);
  expect(browse.page("standard", {}).total).toBe(3);
  expect(browse.page("standard", { availability: "all" }).total).toBe(134);
  const sorted = browse.page("standard", { ...q, attributes: "1,11" });
  expect(
    browse.page("standard", { ...q, attributes: "11,1", cursor: sorted.nextCursor! }).rows,
  ).toEqual(second.rows);
  for (const change of [
    { q: "other" },
    { limit: "32" },
    { category: "trainer" },
    { availability: "playable" },
    { attributes: "2,11" },
  ])
    expect(() => browse.page("standard", { ...q, ...change, cursor: first.nextCursor })).toThrow();
  const other = createBrowseCatalog(provider, index(rows, "replacement"));
  expect(() => other.page("standard", { ...q, cursor: first.nextCursor })).toThrow();
  expect(() =>
    other.lookup("standard", { ids: "209", browseRevision: browse.manifest.browseRevision }),
  ).toThrow();
  expect(other.manifest.browseRevision).not.toBe(browse.manifest.browseRevision);
  expect(other.manifest.formatRevisions).toEqual(browse.manifest.formatRevisions);
});

test("discovery never materializes an entire face catalog; only looked-up or frozen matchup IDs can request faces", async () => {
  const pkg = sample();
  const p = pkg.profiles.standard!;
  const face = vi.fn((id: string) => p.face!(id));
  const profile: ResolvedProfile = {
    content: p.content,
    rules: p.rules,
    summary: p.summary!,
    face,
    get catalog(): never {
      throw Error("EAGER_CATALOG");
    },
  };
  const provider = { ...pkg, profiles: { standard: profile } };
  const s = await createDojoServer({
    provider,
    browseIndex: bytes([row("cn:8000")]),
    nextMatchSeed: () => 425,
  });
  try {
    const pub = api(s),
      manifest = await pub("catalog");
    const base = "catalog/formats/standard/";
    const preview = await pub(base + "prints?availability=all&q=EX");
    expect(preview).toMatchObject({
      browseRevision: manifest.browseRevision,
      total: 1,
      rows: [{ ...row("cn:8000"), eligibility: "unknown", availability: "catalog_only" }],
    });
    expect(preview.rows[0]).not.toHaveProperty("gameplayId");
    expect(preview.rows[0]).not.toHaveProperty("attacksSummary");
    expect(face).not.toHaveBeenCalled();
    const pick = await pub(base + "lookup?ids=cn:209,cn:8000,cn:881");
    expect(Object.keys(pick.cards)).toEqual(["cn:209", "cn:881"]);
    expect(face.mock.calls).toEqual([["cn:209"], ["cn:881"]]);
    face.mockClear();
    await pub("catalog/formats/standard", undefined, "GET", 404);
    const player = api(s, (await registerTestUser(s)).token);
    const { format, cards, name } = provider.presets[0]!;
    const scope = {
      catalogNamespace: "package" as const,
      contentVersion: manifest.contentVersion,
      format,
    };
    const pin = { ...scope, formatRevision: manifest.formatRevisions[format] };
    const ok = await player("decks/import", { ...pin, code: "1 伊布 CN 209" });
    expect(ok).toEqual({ ...pin, cards: [{ printId: "cn:209", count: 1 }], substitutions: [] });
    const wrong = await player(
      "decks/import",
      { ...pin, code: "\n#测试\n1 伊布 CN 209\n1 测试 伊布 EX 8000" },
      "POST",
      400,
    );
    expect(wrong.error).toBe("第4行在当前卡池或赛制中找不到对应印刷");
    await player(
      "decks/import",
      { ...pin, formatRevision: "f".repeat(64), code: "1 伊布 CN 209" },
      "POST",
      409,
    );
    const rogue = [{ printId: "cn:8000", count: 60 }];
    await player(
      "decks/import",
      { format, code: encodeDeckShare({ ...scope, cards: rogue }) },
      "POST",
      400,
    );
    await player("decks", { format, name, cards: rogue }, "POST", 400);
    expect(await player("decks/validate", { format, cards: rogue })).toMatchObject({
      legal: false,
      missingCards: ["cn:8000"],
    });
    const saved = await player("decks", { format, cards, name }, "POST", 201);
    const deck = { deckId: saved.id, revision: saved.revision };
    expect(face).not.toHaveBeenCalled();
    const start = await player(
      "matches/mirror",
      { ...scope, requestId: "single-face", A: deck, B: deck },
      "POST",
      201,
    );
    expect(face.mock.calls.map(([id]) => id).sort(comparePrintId)).toEqual(
      cards.map((c) => c.printId).sort(comparePrintId),
    );
    expect(
      (await s.coordinator.repo.getMatchRecord(start.matchId))!.openingSnapshot.faces,
    ).not.toHaveProperty("cn:8000");
  } finally {
    await s.close();
  }
});

test("all current package presets resolve exact versioned faces; an unadmitted same-ID request is omitted in that format", () => {
  const provider = packageProvider(
    readFileSync(new URL("../../../content/packages/cn-multi-7.3-d.json", import.meta.url)),
  );
  const browse = createBrowseCatalog(provider);
  for (const preset of provider.presets) {
    const ids = preset.cards.map((c) => c.printId);
    const { cards } = browse.lookup(preset.format, { ids: ids.join(",") });
    expect(Object.keys(cards).sort(comparePrintId)).toEqual(ids.sort(comparePrintId));
    expect(
      Object.values(cards).every((c) => c.formats.length === 1 && c.formats[0] === preset.format),
    ).toBe(true);
  }
  const [a, b] = provider.catalog.formats;
  const ca = browse.page(a!, { availability: "all", limit: "1" }).nextCursor;
  expect(() => browse.page(b!, { availability: "all", limit: "1", cursor: ca })).toThrow();
  const cross = Object.keys(provider.profiles[b!]!.content.prints).find(
    (id) => !Object.hasOwn(provider.profiles[a!]!.content.prints, id),
  )!;
  expect(cross).toBeDefined();
  expect(browse.lookup(a!, { ids: cross }).cards).toEqual({});
});

test("bad or stale wire requests fail closed even with wildcard validators", async () => {
  const server = await createDojoServer({ provider: sample() });
  try {
    for (const [path, code] of [
      ["prints?limit=65", 400],
      ["prints?limit=0", 400],
      ["prints?limit=1.2", 400],
      ["prints?category=hidden", 400],
      ["prints?attributes=1,1", 400],
      ["prints?attributes=12", 400],
      ["prints?private=true", 400],
      ["prints?cursor=invalid", 400],
      ["prints?browseRevision=" + "a".repeat(64), 409],
      ["lookup?ids=cn:1,cn:1", 400],
      ["lookup?ids=0", 400],
      ["lookup?ids=cn:0209", 400],
      ["lookup?ids=" + Array.from({ length: 65 }, (_, i) => "cn:" + (i + 1)).join(","), 400],
      ["lookup?ids=cn:1&browseRevision=" + "a".repeat(64), 409],
    ] as const) {
      const r = await server.app.inject({
        method: "GET",
        url: "/api/catalog/formats/standard/" + path,
        headers: { "if-none-match": "*" },
      });
      expect(r.statusCode, path).toBe(code);
      expect(r.headers["cache-control"]).toBe("no-store");
      expect(r.headers.etag).toBeUndefined();
    }
  } finally {
    await server.close();
  }
});

test("optional playable facets filter by trainer subtype, pokemon stage, ruleTag, energyKind, and dedupe", async () => {
  const provider = await verificationProvider();
  const browse = createBrowseCatalog(provider);
  const profile = provider.profiles.standard!;

  const supporters = browse.page("standard", {
    availability: "playable",
    category: "trainer",
    subtype: "supporter",
  });
  expect(supporters.total).toBeGreaterThan(0);
  expect(
    supporters.rows.every((r) => {
      const def = profile.content.definitions[profile.content.prints[r.printId]!.gameplayId]!;
      return def.category === "trainer" && def.subtype === "supporter";
    }),
  ).toBe(true);

  const basics = browse.page("standard", {
    availability: "playable",
    category: "pokemon",
    stage: "basic",
  });
  expect(basics.total).toBeGreaterThan(0);
  expect(
    basics.rows.every((r) => {
      const def = profile.content.definitions[profile.content.prints[r.printId]!.gameplayId]!;
      const mon = def.category === "pokemon" ? def : def.asPokemon;
      return Boolean(mon) && (mon!.stage ?? "basic") === "basic";
    }),
  ).toBe(true);

  const basicEnergies = browse.page("standard", {
    availability: "playable",
    category: "energy",
    energyKind: "basic",
  });
  expect(basicEnergies.total).toBeGreaterThan(0);
  expect(
    basicEnergies.rows.every((r) => {
      const def = profile.content.definitions[profile.content.prints[r.printId]!.gameplayId]!;
      return def.category === "energy" && Boolean(def.basic);
    }),
  ).toBe(true);

  const deduped = browse.page("standard", {
    availability: "playable",
    dedupe: "name",
    limit: "64",
  });
  const names = deduped.rows.map((r) => r.name.normalize("NFKC").trim().toLowerCase());
  expect(new Set(names).size).toBe(names.length);
});
