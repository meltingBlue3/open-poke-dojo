import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { afterAll, beforeAll, expect, test } from "vitest";
import { confirm } from "../../card-content/test/confirmed-fixture.js";
import { fingerprint } from "../src/product-snapshot.js";
import { gxRow } from "../../card-import/test/decision-fixtures.js";
import { buildBatchFacts, registryPrint } from "../src/batch-facts.js";
import { compileEligibility } from "../src/evaluate.js";

const root = resolve(import.meta.dirname, "../../.."),
  cli = join(root, "tools/format-policy/dist/batch-cli.js");
const ref = { uri: "urn:test:batch", revision: "1", locator: "isolated product cohort" };
const official = JSON.parse(
  readFileSync(join(root, "tools/format-policy/examples/cn-expanded-excerpt.json"), "utf8"),
).policy;
const scope = {
  products: ["S"],
  series: [{ code: "3", label: "朱&紫", evidence: ref }],
  evidence: ref,
};
const registry = [
  { printId: "cn:1", gameplayId: "grass", setCode: "S", collectorNumber: "1/S" },
  { printId: "cn:209", gameplayId: "eevee", setCode: "S", collectorNumber: "209/S" },
  { printId: "cn:881", gameplayId: "ball", setCode: "S", collectorNumber: "881/S" },
  { printId: "cn:13927", gameplayId: "other", setCode: "S", collectorNumber: "13927/S" },
];
const dir = mkdtempSync(join(tmpdir(), "opd-batch-facts-")),
  dbPath = join(dir, "source.sqlite3");
let receipt: ReturnType<typeof confirm>;
let src: ReturnType<typeof readConfirmedSource>;
function sql(...statements: string[]) {
  const db = new DatabaseSync(dbPath);
  try {
    for (const x of statements) db.exec(x);
  } finally {
    db.close();
  }
}
function args(cmd: string, ...extra: string[]) {
  return spawnSync(
    process.execPath,
    [
      cli,
      cmd,
      "--store",
      dir,
      "--confirmed-batch",
      receipt.batchId,
      "--manifest-sha256",
      receipt.manifestSha256,
      "--db",
      dbPath,
      "--registry",
      join(dir, "registered.json"),
      "--scope-json",
      JSON.stringify(scope),
      ...extra,
    ],
    { encoding: "utf8" },
  );
}
beforeAll(() => {
  receipt = confirm(dir, (row) => {
    const d = JSON.parse(row.detail_json!),
      l = JSON.parse(row.list_json!);
    d.collectionNumber = row.id + "/S";
    if (row.id === 209 || row.id === 13927) {
      row = { ...row, name: "玛夏多" };
      d.cardName = l.name = "玛夏多";
      d.featureFlag = "1";
      d.retreatCost = 1;
      d.skills = [];
      d.cardFeatureItemList = [
        { featureName: row.id === 209 ? "破罐破摔" : "重置洞穴", featureDesc: "验例" },
      ];
    }
    return { ...row, detail_json: JSON.stringify(d), list_json: JSON.stringify(l) };
  });
  src = readConfirmedSource(dir, receipt.batchId, receipt.manifestSha256);
  writeFileSync(join(dir, "registered.json"), JSON.stringify({ prints: registry }));
  sql(
    "CREATE TABLE commodity_products(commodity_code,series,sales_date)",
    "INSERT INTO commodity_products VALUES ('S','3','2026-11-16')",
  );
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("batch CLI emits exactly the reviewed snapshot; real source-policy compile separates practice admission from tournament evidence", () => {
  const preview = args("preview");
  expect(preview.status, preview.stderr).toBe(0);
  const reviewed = JSON.parse(preview.stdout);
  expect(reviewed.facts).toBeUndefined();
  expect(reviewed.receipt.reviewedProducts).toEqual([
    { code: "S", rows: [{ code: "S", series: "3", salesDate: "2026-11-16" }] },
  ]);
  const emitted = args("emit", "--review-sha256", reviewed.reviewSha256);
  expect(emitted.status, emitted.stderr).toBe(0);
  const { facts, receipt: r } = JSON.parse(emitted.stdout);
  // Same ordered row digest and crosswalk consumed by source-policy authoring.
  expect(r.factsSha256).toBe(
    fingerprint(facts.map((r: { printId: string }) => [r.printId, fingerprint(r)])),
  );
  expect(
    facts.map((r: { printId: string; gameplayId: string }) => [r.printId, r.gameplayId]),
  ).toEqual(registry.map((r) => [r.printId, r.gameplayId]));
  const p = buildBatchFacts(src, dbPath, registry, scope).facts;
  const find = (id: string) => p.find((r) => r.printId === id)!.facts;
  const run = compileEligibility(
    official,
    p.map((r) => r.facts),
  );
  expect(run(find("cn:881").key, "2026-11-16", "practice")).toMatchObject({
    physicalEligibility: { verdict: "unknown" },
    decision: { reason: "reviewed_product_practice", verdict: "legal" },
  });
  expect(run(find("cn:209").key, "2026-11-16", "practice").decision).toMatchObject({
    reason: "banned",
    clauseIds: ["marshadow-let-loose"],
  });
  expect(run(find("cn:13927").key, "2026-11-16", "practice").decision.reason).toBe(
    "reviewed_product_practice",
  );
  expect(run(find("cn:13927").key, "2026-11-16", "tournament").decision.verdict).toBe("unknown");
  const witness = find("cn:881");
  const later = {
    ...witness,
    key: "other:print",
    release: { kind: "on" as const, date: "2026-12-01", evidence: ref },
  };
  const proxy = {
    id: "fixture-proxy",
    print: { key: later.key, revision: later.revision },
    witness: { key: witness.key, revision: witness.revision },
    evidence: ref,
  };
  const withProxy = compileEligibility({ ...official, practiceReprints: [proxy] }, [
    later,
    witness,
  ]);
  expect(withProxy(later.key, "2026-11-16", "practice").decision.reason).toBe(
    "witness_not_strictly_legal",
  );
  expect(find("cn:881").practiceProduct?.completeAbilities).toBe(false);
  const incomplete = structuredClone(find("cn:13927"));
  incomplete.practiceProduct!.completeAbilities = false;
  expect(
    compileEligibility(official, [incomplete])(incomplete.key, "2026-11-16", "practice").decision
      .reason,
  ).toBe("possible_ban");
  expect(
    compileEligibility({ ...official, banCoverage: "partial" }, [find("cn:881")])(
      find("cn:881").key,
      "2026-11-16",
      "practice",
    ).decision.reason,
  ).toBe("ban_list_partial");
});

test("unreviewed cohort, missing row, duplicate identical row, conflicting row and invalid date never attest a release; corrections need a new receipt", () => {
  const build = () => buildBatchFacts(src, dbPath, registry, scope);
  const original = build(),
    same = () =>
      sql(
        "DELETE FROM commodity_products",
        "INSERT INTO commodity_products VALUES ('S','3','2026-11-16')",
      );
  try {
    expect(buildBatchFacts(src, dbPath, [...registry].reverse(), scope)).toEqual(original);
    for (const [statement, reason] of [
      ["DELETE FROM commodity_products", "missing_product"],
      ["INSERT INTO commodity_products VALUES ('S','3','2026-11-16')", "ambiguous_product"],
      ["INSERT INTO commodity_products VALUES ('S','3','2026-11-18')", "ambiguous_product"],
      ["UPDATE commodity_products SET sales_date='2026-02-30'", "invalid_sales_date"],
    ] as const) {
      same();
      sql(statement);
      const got = build();
      expect(got.diagnostics.some((x) => x.reason === reason)).toBe(true);
      expect(got.facts.every((r) => !r.facts.release && !r.facts.practiceProduct)).toBe(true);
    }
    same();
    sql("UPDATE commodity_products SET sales_date='2026-11-17'");
    const corrected = build(),
      row = corrected.facts.find((p) => p.printId === "cn:881")!.facts;
    expect(corrected.receipt.cardRowsSha256).toBe(original.receipt.cardRowsSha256);
    expect(corrected.reviewSha256).not.toBe(original.reviewSha256);
    expect(corrected.receipt.factsSha256).not.toBe(original.receipt.factsSha256);
    expect(args("emit", "--review-sha256", original.reviewSha256)).toMatchObject({
      status: 1,
      stdout: "",
      stderr: expect.stringContaining("STALE_BATCH_REVIEW"),
    });
    expect(compileEligibility(official, [row])(row.key, "2026-11-16", "practice")).toMatchObject({
      physicalEligibility: { verdict: "unknown" },
      decision: { verdict: "illegal", reason: "before_practice_product_sale" },
    });
    expect(
      buildBatchFacts(src, dbPath, registry, { ...scope, products: ["other"] }).facts.every(
        (r) => !r.facts.practiceProduct,
      ),
    ).toBe(true);
    expect(
      buildBatchFacts(src, dbPath, registry, { ...scope, series: [] }).facts.every(
        (r) => !r.facts.series && !r.facts.practiceProduct?.series,
      ),
    ).toBe(true);
  } finally {
    same();
  }
});
test("bad registry join, changed seven-column card data and wrong batch pin fail closed; incomplete identities stay unselected", () => {
  expect(() =>
    buildBatchFacts(src, dbPath, [{ ...registry[0], collectorNumber: "other" }], scope),
  ).toThrow("REGISTRY_SOURCE_MISMATCH");
  const report = buildBatchFacts(
    src,
    dbPath,
    [
      { printId: "cn:1", gameplayId: "grass" },
      { ...registry[0], printId: "cn:99999" },
    ],
    scope,
  );
  expect(report.facts).toEqual([]);
  expect(report.diagnostics.map((d) => d.reason)).toEqual([
    "incomplete_print_identity",
    "missing_confirmed_print",
  ]);
  try {
    sql("UPDATE cards SET name='changed' WHERE id=1");
    expect(() => buildBatchFacts(src, dbPath, registry, scope)).toThrow("CARD_SNAPSHOT_MISMATCH");
  } finally {
    sql("UPDATE cards SET name='基本草能量' WHERE id=1");
  }
  expect(() => readConfirmedSource(dir, receipt.batchId, "0".repeat(64))).toThrow();
});

test("receipt enumerates actual confirmed correction applications without copying card text", () => {
  const tmp = mkdtempSync(join(tmpdir(), "opd-batch-correction-"));
  try {
    const rc = confirm(tmp, (r) => (r.id === 881 ? { ...r, ...gxRow() } : r));
    const source = readConfirmedSource(tmp, rc.batchId, rc.manifestSha256);
    const dbFile = join(tmp, "source.sqlite3"),
      db = new DatabaseSync(dbFile);
    try {
      db.exec("CREATE TABLE commodity_products(commodity_code,series,sales_date)");
    } finally {
      db.close();
    }
    const result = buildBatchFacts(
      source,
      dbFile,
      [{ printId: "cn:1716", gameplayId: "Y278", setCode: "CSM2DC", collectorNumber: "131/342" }],
      scope,
    );
    expect(result.corrections).toEqual([
      {
        printId: "cn:1716",
        decisionId: "dec-e0766-gx-extra-energy",
        revision: 1,
        outcome: "applied",
        fieldPath: "abilityCost",
      },
    ]);
    expect(result.receipt.receiptSha256).toBe(source.receiptSha256);
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
});

test("all checked-in v2 registry shards validate; emitted crosswalk never includes display or unknown fields", () => {
  const dir = join(root, "content/source/cards");
  const raw = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).prints);
  expect(raw.some((p) => p.slotText)).toBe(true);
  const parsed = registryPrint.array().parse(raw);
  expect(parsed.length).toBe(raw.length);
  expect(parsed.every((p) => !("text" in p) && !("slotText" in p))).toBe(true);
  expect(() => registryPrint.parse({ ...raw[0], unknown_extra: true })).toThrow();
});

test("coverage scans the full confirmed source without a registry and does not label counts as eligible or playable", () => {
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "coverage",
      "--store",
      dir,
      "--confirmed-batch",
      receipt.batchId,
      "--manifest-sha256",
      receipt.manifestSha256,
      "--db",
      dbPath,
    ],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({
    sourcePrints: 4,
    productRows: 1,
    productJoins: { matched: 4, ambiguous_product: 0, missing_product: 0 },
    practiceAbilityInventory: { complete: 2, incomplete: 2 },
    eligiblePrintCount: null,
    playablePrintCount: null,
  });
  expect(report).not.toHaveProperty("facts");
  expect(args("coverage").status).toBe(1);
});
