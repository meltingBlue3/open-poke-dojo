import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  readConfirmedSource,
  type ConfirmedSource,
  type CorrectionDecision,
} from "@open-poke-dojo/card-import";
import { canonicalBytes, packageBodySchema } from "@open-poke-dojo/cards";
import { sha256 } from "../src/hash.js";
import { matchEnergy } from "@open-poke-dojo/engine";
import { planDrafts, writeDrafts, scaffold } from "../src/recipe-drafts.js";
import { recipeReport } from "../src/recipes.js";
import { confirm } from "./confirmed-fixture.js";

const root = resolve(import.meta.dirname, "../../..");
let base: string,
  store: string,
  pin: { batchId: string; manifestSha256: string },
  source: ConfirmedSource;
const identity = [
  { printId: "cn:1", gameplayId: "test.grass", definitionId: "test.grass.1", attacks: [] },
  {
    printId: "cn:209",
    gameplayId: "test.mon",
    definitionId: "test.mon.1",
    attacks: [{ sourceSlot: "209:D:1", id: "test.bite" }],
  },
];
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
function map(cards = identity) {
  return { confirmedBatchId: pin.batchId, manifestSha256: pin.manifestSha256, cards };
}
function args(dir: string) {
  return [
    "--store",
    store,
    "--confirmed-batch",
    pin.batchId,
    "--manifest-sha256",
    pin.manifestSha256,
    "--ids",
    "cn:209,cn:1",
    "--map",
    join(base, "mapping.json"),
    "--draft-dir",
    dir,
  ];
}
function cli(args: string[]) {
  return spawnSync(
    process.execPath,
    [join(root, "tools/card-content/dist/recipes-cli.js"), ...args],
    { encoding: "utf8" },
  );
}
const decision: CorrectionDecision = {
  decisionId: "reviewed-retreat",
  revision: 1,
  status: "approved",
  actionType: "supplement_base_field",
  scope: {
    region: "CN",
    language: "zh-CN",
    sourceSystem: "wishlab-sqlite",
    dataset: "cards",
    printIds: [209],
    effectiveFrom: "2026-01-01T00:00:00Z",
    effectiveTo: null,
  },
  precondition: {
    fieldPath: "detail.retreatCost",
    expectedRawValue: null,
    expectedCardName: "伊布",
    expectedCardType: "1",
    expectedMissingness: "missing_key",
  },
  adoptedValue: 1,
  evidence: "Synthetic fixture review of retreat cost",
};
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "opd-drafts-"));
  store = join(base, "source");
  mkdirSync(store);
  pin = confirm(
    store,
    (row) => {
      if (row.id !== 209) return row;
      const d = JSON.parse(row.detail_json!);
      delete d.retreatCost;
      return { ...row, detail_json: JSON.stringify(d) };
    },
    [decision],
  );
  source = readConfirmedSource(store, pin.batchId, pin.manifestSha256);
  writeFileSync(join(base, "mapping.json"), bytes(map()));
}, 30000);
afterAll(() => {
  if (base) rmSync(base, { recursive: true, force: true });
});

test("CLI materializes two exact v2 shards and reproducible case/evidence manifests in external scratch", () => {
  const a = join(base, "a"),
    b = join(base, "b");
  for (const dir of [a, b]) {
    const out = cli(args(dir));
    expect(out.status, out.stderr).toBe(0);
    expect(JSON.parse(out.stdout)).toMatchObject({ drafts: 2, reviewOnly: true });
  }
  for (const file of readdirSync(a))
    expect(readFileSync(join(a, file))).toEqual(readFileSync(join(b, file)));
  const read = (f: string) => JSON.parse(readFileSync(join(a, f), "utf8"));
  const e = read("print-cn-1.draft.json"),
    mon = read("print-cn-209.draft.json"),
    report = read("review.json");
  const v2 = packageBodySchema.pick({ prints: true, revisions: true });
  expect(v2.parse(e)).toEqual(e);
  expect(v2.parse(mon)).toEqual(mon);
  expect(mon.revisions[0].definition).toEqual({
    gameplayId: "test.mon",
    definitionId: "test.mon.1",
    name: "伊布",
    category: "pokemon",
    basic: true,
    stage: "basic",
    hp: 60,
    attribute: 11,
    retreat: 1,
    weakness: { attribute: 6, factor: 2 },
    resistance: null,
    abilities: [],
    attacks: [{ id: "test.bite", name: "啃咬", damage: 20, cost: [11] }],
  });
  expect(report).toMatchObject({
    receiptSha256: source.receiptSha256,
    pin: { confirmedBatchId: pin.batchId, manifestSha256: pin.manifestSha256 },
    prints: [
      {
        family: "basic_energy",
        sha256: sha256(canonicalBytes(e)),
        testCases: [
          { when: { cost: [1] }, then: { payable: true } },
          { when: { cost: [1, 1] }, then: { payable: false } },
          { when: { cost: [2] }, then: { payable: false } },
        ],
      },
      {
        family: "textless_fixed_damage",
        sha256: sha256(canonicalBytes(mon)),
        slots: [{ memberId: "D0033" }],
        corrections: [
          {
            decisionId: decision.decisionId,
            revision: 1,
            fieldPath: "detail.retreatCost",
            outcome: "applied",
            value: 1,
          },
        ],
        testCases: [
          {
            given: { attachedBasicUnits: [1] },
            when: { attack: "test.bite" },
            then: { legal: true, damage: 20 },
          },
          {
            given: { attachedBasicUnits: [] },
            when: { attack: "test.bite" },
            then: { legal: false },
          },
        ],
      },
    ],
  });
  expect(JSON.stringify(report)).not.toMatch(
    /rawText|playablePrintIds|effectiveDefinitions|reviewedDefinitions/,
  );
  const runCases = () =>
    spawnSync(process.execPath, ["--test", join(a, "cases.test.mjs")], {
      cwd: root,
      encoding: "utf8",
    });
  const passed = runCases();
  expect(passed.status, passed.stdout + passed.stderr).toBe(0);
  // Keep the expected cases fixed and change just the draft: the scaffold must detect the regression.
  mon.revisions[0].definition.attacks[0].damage = 30;
  writeFileSync(join(a, "print-cn-209.draft.json"), bytes(mon));
  expect(runCases().status).toBe(1);
  mon.revisions[0].definition.attacks[0].damage = 20;
  mon.revisions[0].definition.attacks[0].cost = [1]; // fixture's successful payment uses one Grass even for Colorless
  writeFileSync(join(a, "print-cn-209.draft.json"), bytes(mon));
  expect(runCases().status).toBe(1);
  const saved = readFileSync(join(a, "review.json"));
  expect(cli(args(a)).status).toBe(1);
  expect(readFileSync(join(a, "review.json"))).toEqual(saved);
}, 30000);

test("only the same vetted scalar and proven resolution can suppress the old finding", () => {
  const withChange = (
    edit: (p: ReturnType<ConfirmedSource["readPrint"]>) => ReturnType<ConfirmedSource["readPrint"]>,
  ) =>
    recipeReport({ ...source, readPrint: (id) => edit(source.readPrint(id)) }, ["cn:209"])
      .prints[0]!;
  for (const row of [
    withChange((p) => ({ ...p, archive: { ...p.archive, resolvedFindingKeys: [] } })),
    withChange((p) => ({
      ...p,
      archive: { ...p.archive, baseFacts: { ...p.archive.baseFacts, retreatCost: 2 } },
    })),
    withChange((p) => ({
      ...p,
      archive: {
        ...p.archive,
        decisionApplications: p.archive.decisionApplications.map((d) => ({ ...d, revision: 2 })),
      },
    })),
    withChange((p) => ({
      ...p,
      archive: {
        ...p.archive,
        decisionApplications: p.archive.decisionApplications.map((d) => ({
          ...d,
          outcome: "conflict_unresolved" as const,
        })),
      },
    })),
    recipeReport({ ...source, decisions: [{ ...decision, actionType: "keep_raw_and_restrict" }] }, [
      "cn:209",
    ]).prints[0]!,
    recipeReport({ ...source, decisions: [] }, ["cn:209"]).prints[0]!,
  ])
    expect(row.status).toBe("needs_review");
  const fixed = join(base, "fixed");
  mkdirSync(fixed);
  const f = confirm(fixed, (row) => row, [decision]);
  expect(
    recipeReport(readConfirmedSource(fixed, f.batchId, f.manifestSha256), ["cn:209"]).prints[0],
  ).toMatchObject({
    status: "candidate",
    evidence: { corrections: [{ outcome: "not_needed_upstream_fixed" }] },
  });
}, 30000);

test("unknown benefit, even inside a textless slot, and changed attack cost never materialize", () => {
  for (const [label, extra] of [
    ["benefit", { extraBenefit: "unexpected" }],
    ["cost", { abilityCost: "1" }],
  ] as const) {
    const path = join(base, label);
    mkdirSync(path);
    const f = confirm(path, (row) => {
      if (row.id !== 209) return row;
      const d = JSON.parse(row.detail_json!);
      Object.assign(d.abilityItemList[0], extra);
      return { ...row, detail_json: JSON.stringify(d) };
    });
    const s = readConfirmedSource(path, f.batchId, f.manifestSha256);
    expect(() =>
      planDrafts(
        s,
        ["cn:209", "cn:1"],
        bytes({ cards: identity, confirmedBatchId: f.batchId, manifestSha256: f.manifestSha256 }),
      ),
    ).toThrow(/needs review/);
  }
}, 30000);

test("explicit pin, unique gameplay/revision/attack IDs and exact selection and slot authority are required", () => {
  const energy = identity[0]!,
    mon = identity[1]!;
  for (const v of [
    { ...map(), confirmedBatchId: "another" },
    { ...map(), manifestSha256: "another" },
    map([energy, energy]),
    map([energy]),
    map([energy, { ...mon, gameplayId: energy.gameplayId }]),
    map([energy, { ...mon, definitionId: energy.definitionId }]),
    map([energy, { ...mon, definitionId: "GC-000544.v1" }]),
    map([energy, { ...mon, gameplayId: "GC-000544" }]),
    map([energy, { ...mon, attacks: [] }]),
    map([energy, { ...mon, attacks: [{ sourceSlot: "209:D:2", id: "other" }] }]),
    map([energy, { ...mon, attacks: [...mon.attacks, ...mon.attacks] }]),
    map([energy, { ...mon, definitionId: "../escape" }]),
  ])
    expect(() => planDrafts(source, ["cn:1", "cn:209"], bytes(v))).toThrow();
  expect(() =>
    planDrafts(source, ["cn:1", "cn:209"], Buffer.from('{"cards":[],"cards":[]}')),
  ).toThrow(/duplicate key/);
});

test("reject checkout and source store (also behind symlinks), existing or partial output", () => {
  const plan = planDrafts(source, ["cn:1", "cn:209"], bytes(map()));
  const link = join(base, "checkout-link");
  symlinkSync(join(root, "content/source/cards"), link, "dir");
  for (const p of [
    join(store, "bad"),
    join(root, "content/source/cards", "bad"),
    join(link, "bad"),
  ]) {
    expect(() => writeDrafts(p, store, plan)).toThrow();
    expect(existsSync(p)).toBe(false);
  }
  const output = join(base, "rejected");
  const opts = args(output);
  opts[opts.indexOf("cn:209,cn:1")] = "cn:881,cn:209";
  const r = cli(opts);
  expect(r.status).toBe(1);
  expect(r.stdout).toBe("");
  expect(existsSync(output)).toBe(false);
}, 30000);

test("mixed typed/colorless costs generate a truly unpayable wrong-color counterexample", () => {
  const card = planDrafts(source, ["cn:209"], bytes(map([identity[1]!]))).records[0]!.card
    .revisions[0]!.definition;
  if (card.category !== "pokemon") throw Error("not a Pokémon");
  const attack = { ...card.attacks[0]!, cost: [1, 11] as const };
  const cases = scaffold({ ...card, attacks: [{ ...attack, cost: [...attack.cost] }] });
  expect(cases).toHaveLength(3);
  for (const c of cases) {
    if (!("attachedBasicUnits" in c.given) || !("legal" in c.then))
      throw Error("wrong case family");
    expect(
      matchEnergy(
        attack.cost,
        c.given.attachedBasicUnits.map((x) => [x]),
      ) !== null,
    ).toBe(c.then.legal);
  }
});
