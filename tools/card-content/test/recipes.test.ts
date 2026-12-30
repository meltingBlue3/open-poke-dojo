import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readConfirmedSource, type ConfirmedSource } from "@open-poke-dojo/card-import";
import { recipeReport, maxRecipePrints } from "../src/recipes.js";
import { confirm } from "./confirmed-fixture.js";

const cli = resolve(import.meta.dirname, "../dist/recipes-cli.js");
let dir: string, opts: string[], source: ConfirmedSource;
function run(args: string[], path = cli) {
  return spawnSync(process.execPath, [path, ...args], { encoding: "utf8" });
}
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "opd-recipes-"));
  const { batchId, manifestSha256 } = confirm(dir);
  opts = ["--store", dir, "--confirmed-batch", batchId, "--manifest-sha256", manifestSha256];
  source = readConfirmedSource(dir, batchId, manifestSha256);
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test("real CLI emits deterministic print-scoped recipes, not authored revisions, membership or copied card text", () => {
  const original = readFileSync(join(dir, "handoffs.sqlite3"));
  const out = run([...opts, "--ids", "cn:881,cn:209,cn:1,cn:13927"]);
  expect(out.status, out.stderr).toBe(0);
  expect(run([...opts, "--ids", "cn:1,cn:209,cn:881,cn:13927"]).stdout).toBe(out.stdout);
  expect(JSON.parse(out.stdout)).toMatchObject({
    kind: "card_recipe_review",
    reviewOnly: true,
    pin: {
      confirmedBatchId: source.receipt.batchId,
      materialBatchId: source.receipt.materialBatchId,
      manifestSha256: source.receipt.manifestSha256,
    },
    sourcePrintCount: 4,
    selectedPrintCount: 4,
    prints: [
      {
        status: "candidate",
        recipe: { family: "basic_energy", parameters: { basic: true, provides: [1] } },
        evidence: { slots: [{ slotKey: "1:B:1", memberId: "B01" }] },
      },
      {
        status: "candidate",
        recipe: {
          family: "textless_fixed_damage",
          parameters: {
            stage: "basic",
            hp: 60,
            attribute: 11,
            retreat: 1,
            weakness: { attribute: 6, factor: 2 },
            resistance: null,
            attacks: [{ sourceSlot: "209:D:1", cost: [11], damage: 20 }],
          },
        },
        evidence: {
          slots: [
            { originalOrder: 1, memberId: "D0033", sourceFieldPath: "detail.abilityItemList[1]" },
          ],
        },
      },
      {
        status: "needs_review",
        diagnostics: [{ code: "unsupported_category", path: "detail.cardType" }],
      },
      {
        status: "needs_review",
        diagnostics: expect.arrayContaining([
          expect.objectContaining({ code: "missing_retreat_cost" }),
        ]),
      },
    ],
  });
  for (const field of [
    "rawName",
    "rawText",
    "cardName",
    "imageUrl",
    "gameplayId",
    "definitionId",
    "playablePrintIds",
    "啃咬",
    "高级球",
  ])
    expect(out.stdout).not.toContain(field);
  const input = join(dir, "review.json"),
    built = join(dir, "package.json");
  writeFileSync(input, out.stdout);
  expect(
    run(["build", "--input", input, "--out", built], resolve(import.meta.dirname, "../dist/cli.js"))
      .status,
  ).toBe(1);
  expect(readFileSync(join(dir, "handoffs.sqlite3"))).toEqual(original);
});

test("refuses ambiguous selectors, unpinned input or more than one bounded review before writing output", () => {
  for (const args of [
    [...opts],
    [...opts, "--ids", "cn:1,cn:01"],
    [...opts, "--ids", "cn:1,cn:1"],
    [...opts, "--ids", "伊布"],
    [...opts, "--ids", "cn:209,cn:999999"],
    [...opts, "--ids", "cn:1", "--all"],
    [
      ...opts,
      "--ids",
      Array.from({ length: maxRecipePrints + 1 }, (_, i) => "cn:" + (i + 1)).join(","),
    ],
    [...opts.slice(0, -1), "0".repeat(64), "--ids", "cn:1"],
  ]) {
    const r = run(args);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
  }
});

test("a confirmed but unsupported +20 weakness or unexpected basic energy text has no partial recipe", () => {
  const other = mkdtempSync(join(tmpdir(), "opd-recipe-rejected-"));
  try {
    const pin = confirm(other, (row) => {
      const d = JSON.parse(row.detail_json!);
      if (row.id === 209) d.weaknessFormula = "+20";
      if (row.id === 1) d.ruleText = "synthetic additional effect";
      return { ...row, detail_json: JSON.stringify(d) };
    });
    const r = run([
      "--store",
      other,
      "--confirmed-batch",
      pin.batchId,
      "--manifest-sha256",
      pin.manifestSha256,
      "--ids",
      "cn:1,cn:209",
    ]);
    expect(r.status, r.stderr).toBe(0);
    const rows = JSON.parse(r.stdout).prints;
    expect(rows).toMatchObject([
      {
        status: "needs_review",
        diagnostics: expect.arrayContaining([
          { code: "unreviewed_rule_text", path: "detail.ruleText" },
        ]),
      },
      {
        status: "needs_review",
        diagnostics: expect.arrayContaining([
          { code: "unsupported_weakness", path: "detail.weaknessFormula" },
        ]),
      },
    ]);
    for (const row of rows) expect(row).not.toHaveProperty("recipe");
    expect(r.stdout).not.toContain("synthetic additional effect");
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("a confirmed print missing an entire slot is refused even when its remaining member matches", () => {
  const other = mkdtempSync(join(tmpdir(), "opd-recipe-incomplete-"));
  try {
    const pin = confirm(other, (row) => {
      if (row.id !== 209) return row;
      // 1686 shares the fixture's first reviewed member, but also has a second attack.
      const id = 1686,
        name = "光电伞蜥";
      const rewrite = (json: string, key: string) =>
        JSON.stringify({ ...JSON.parse(json), id, [key]: name });
      return {
        ...row,
        id,
        name,
        list_json: rewrite(row.list_json, "name"),
        detail_json: rewrite(row.detail_json!, "cardName"),
      };
    });
    const changed = readConfirmedSource(other, pin.batchId, pin.manifestSha256);
    expect(changed.readPrint(1686).lineage.slots.map((s) => s.memberId)).toEqual(["D0033"]);
    const [print] = recipeReport(changed, ["cn:1686"]).prints;
    expect(print).toMatchObject({
      status: "needs_review",
      diagnostics: expect.arrayContaining([
        { code: "unverified_reference_slot_sequence", path: "09.printIndex.members" },
      ]),
    });
    expect(print).not.toHaveProperty("recipe");
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("never emits a partial candidate for mixed, incomplete or ambiguous source facts", () => {
  type Print = ReturnType<ConfirmedSource["readPrint"]>;
  const patchDetail = (p: Print, additions: object) => ({
    ...p,
    raw: {
      ...p.raw,
      detail_json: JSON.stringify({ ...JSON.parse(p.raw.detail_json!), ...additions }),
    },
  });
  const cases: [number, (p: Print) => Print, string][] = [
    [209, (p) => patchDetail(p, { skills: [{}] }), "unsupported_additional_slot"],
    [
      209,
      (p) => ({
        ...p,
        archive: {
          ...p.archive,
          baseFacts: { ...p.archive.baseFacts, weaknessPairStatus: "partial_anomaly" },
        },
      }),
      "unsupported_weakness",
    ],
    [209, (p) => patchDetail(p, { unclassifiedRule: true }), "unsupported_field"],
    [
      209,
      (p) => ({ ...p, lineage: { ...p.lineage, slots: [] } }),
      "unverified_reference_slot_sequence",
    ],
    [
      209,
      (p) => ({ ...p, lineage: { ...p.lineage, detached: true } }),
      "unverified_print_identity",
    ],
    [
      209,
      (p) => ({
        ...p,
        lineage: { ...p.lineage, slots: p.lineage.slots.map((s) => ({ ...s, memberId: null })) },
      }),
      "unverified_reference_slot_sequence",
    ],
    [
      209,
      (p) => ({
        ...p,
        archive: {
          ...p.archive,
          rawSlots: p.archive.rawSlots.map((s) => ({ ...s, sentinelRaw: null })),
        },
      }),
      "unverified_textless_slot",
    ],
    [
      209,
      (p) => ({
        ...p,
        archive: {
          ...p.archive,
          rawSlots: p.archive.rawSlots.map((s) => ({
            ...s,
            cost: { ...s.cost!, parseComplete: false },
          })),
        },
      }),
      "unverified_attack_cost",
    ],
    [
      209,
      (p) => ({
        ...p,
        archive: {
          ...p.archive,
          rawSlots: p.archive.rawSlots.map((s) => ({
            ...s,
            damage: { ...s.damage!, kind: "plus" as const },
          })),
        },
      }),
      "not_fixed_damage",
    ],
    [
      1,
      (p) => ({
        ...p,
        archive: { ...p.archive, baseFacts: { ...p.archive.baseFacts, attributeCode: 8 } },
      }),
      "unverified_basic_energy_attribute",
    ],
  ];
  for (const [id, edit, code] of cases) {
    const report = recipeReport({ ...source, readPrint: (n) => edit(source.readPrint(n)) }, [
      "cn:" + id,
    ]).prints[0]!;
    expect(report.status, code).toBe("needs_review");
    expect(report.diagnostics, code).toEqual(
      expect.arrayContaining([expect.objectContaining({ code })]),
    );
    expect(report).not.toHaveProperty("recipe");
  }
});
