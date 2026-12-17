import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import * as deps from "../src/dependencies.js";
import { AtomicHandoffStore } from "../src/handoff.js";
import * as incremental from "../src/incremental.js";
import { runCardPipeline } from "../src/pipeline.js";
import type { PipelineResult, RawCardRow, ReverseDependencyEdge } from "../src/types.js";
import { attestedFixture, missingRetreatRow, readerRow } from "./decision-fixtures.js";

// Frozen CN rows with image URLs and display-only details omitted.
const eevee: RawCardRow = {
  id: 209,
  name: "伊布",
  yoren_code: "P133",
  commodity_code: "CSM1aC",
  card_type: "1",
  detail_json:
    '{"id":209,"evolveText":"基础","cardName":"伊布","regulationMarkText":"B","collectionNumber":"109/151","commodityCode":"CSM1aC","rarity":"1","rarityText":"C","hp":60,"attribute":"11","yorenCode":"P133","cardType":"1","cardTypeText":"宝可梦","featureFlag":"2","abilityItemList":[{"abilityName":"啃咬","abilityText":"none","abilityCost":"11","abilityDamage":"20"}],"pokemonCategory":"进化宝可梦","weaknessType":"6","weaknessFormula":"×2","retreatCost":1,"pokedexCode":"133","height":0.3,"weight":6.5,"collectionFlag":0}',
  list_json:
    '{"id":209,"name":"伊布","yorenCode":"P133","cardType":"1","nameSamePokemonId":107,"commodityCode":"CSM1aC"}',
  image_url: null,
  cdn_image_url: null,
  local_image_path: null,
  updated_at: null,
};
const lycanroc: RawCardRow = {
  id: 7952,
  name: "鬃岩狼人VMAX",
  yoren_code: "Y848",
  commodity_code: "CS4bC",
  card_type: "1",
  detail_json:
    '{"id":7952,"evolveText":"V进化","cardName":"鬃岩狼人VMAX","regulationMarkText":"E","collectionNumber":"068/132","commodityCode":"CS4bC","rarity":"6","rarityText":"RRR","hp":320,"attribute":"6","yorenCode":"Y848","cardType":"1","cardTypeText":"宝可梦","featureFlag":"2","abilityItemList":[{"abilityName":"狩猎爪","abilityText":"选择对手场上的1只剩余HP在「60」点以下（包含「60」）的宝可梦，使其【昏厥】。","abilityCost":"6","abilityDamage":"none"},{"abilityName":"极巨锋刃","abilityText":"给对手的1只备战宝可梦，也造成30点伤害。[备战宝可梦不计算弱点、抗性。]","abilityCost":"6,6,11","abilityDamage":"190"}],"ruleText":"当宝可梦VMAX【昏厥】时，对手将拿取3张奖赏卡。","weaknessType":"1","weaknessFormula":"×2","retreatCost":1,"pokemonType":"1|2","collectionFlag":0}',
  list_json:
    '{"id":7952,"name":"鬃岩狼人VMAX","yorenCode":"Y848","cardType":"1","pokemonType":"1|2","nameSamePokemonId":2068,"commodityCode":"CS4bC"}',
  image_url: null,
  cdn_image_url: null,
  local_image_path: null,
  updated_at: null,
};

const scope = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "full_snapshot",
  completeCredential: true,
  effectiveAt: "2026-12-16T00:00:00Z",
} as const;
let store: AtomicHandoffStore;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fact-readers-"));
  store = new AtomicHandoffStore(root);
  return () => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  };
});
function submit(result: PipelineResult, handoffId: string) {
  return store.confirmHandoff({
    result,
    handoffId,
    expectedPredecessorBatchId: result.manifest.predecessorBatchId,
    confirmedAt: "2026-12-16T01:00:00Z",
  }).status;
}
function input(rawRows: RawCardRow[]) {
  return { rawRows, scope: attestedFixture(scope, rawRows), purpose: "formal" as const };
}

it("P05 detects a 209 HP-only change and resolves the exact HP reader despite identical 09 projection", () => {
  const original = runCardPipeline(input([eevee, lycanroc, readerRow()]));
  expect(submit(original, "first")).toBe("confirmed");
  const previous = store.loadBatch();
  const changed = { ...eevee, detail_json: eevee.detail_json!.replace('"hp":60', '"hp":70') };
  const next = runCardPipeline({ ...input([changed, lycanroc, readerRow()]), previous });
  expect(next.canHandoff).toBe(true);
  expect(next.snapshot.digests.projection09Sha256).toBe(
    previous.snapshot.digests.projection09Sha256,
  );
  expect(next.snapshot.digests.sevenColumnSha256).not.toBe(
    previous.snapshot.digests.sevenColumnSha256,
  );
  expect(next.verification.changeSet?.continuingChangedPrintIds).toEqual([209]);
  expect(next.verification.affected).toContain(7952);
  expect(next.verification.transition.evidenceChanges).toMatchObject([
    {
      printId: 209,
      fields: expect.arrayContaining([
        expect.objectContaining({
          path: "baseFacts",
          before: expect.objectContaining({ hp: 60 }),
          after: expect.objectContaining({ hp: 70 }),
        }),
      ]),
    },
  ]);
  for (const [batch, hp] of [
    [previous, 60],
    [next, 70],
  ] as const) {
    expect(batch.archiveById.get(209)?.baseFacts.hp).toBe(hp);
    expect(deps.readersOfFact(batch.reverseDependencies, 209, "hp")).toMatchObject([
      {
        sourcePrintId: 209,
        factKey: String(hp),
        readerPrintId: 7952,
        readerSlotKey: "7952:E:1",
        condition: expect.stringContaining("剩余HP"),
      },
    ]);
    expect(deps.readersOfFact(batch.reverseDependencies, 209, "retreat_cost")).toMatchObject([
      { readerSlotKey: "15283:E:1" },
    ]);
  }
});

it("P38 rejects an equal-count retreat reader substitution on the incremental side and preserves the confirmed batch", () => {
  const initial = runCardPipeline(input([missingRetreatRow()]));
  expect(submit(initial, "first")).toBe("confirmed");
  const previous = store.loadBatch();
  const options = {
    ...input([missingRetreatRow(), readerRow()]),
    matrix09Path: resolve(
      import.meta.dirname,
      "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
    ),
  };
  const review = runCardPipeline(options);
  const approved = {
    ...options,
    scope: {
      ...options.scope,
      attestation: {
        ...options.scope.attestation!,
        approvedMatrixDiffSha256: review.verification.matrixDiffSha256!,
      },
    },
  };
  const full = runCardPipeline(approved);
  expect(full.canHandoff).toBe(true);
  expect(full.matrix09Check?.slotMembers["15283:D:2"]?.memberId).toBe("D1588");
  expect(deps.readersOfFact(full.reverseDependencies, 13927, "retreat_cost")).toMatchObject([
    { readerSlotKey: "15283:E:1", readerRef: "E1351" },
  ]);

  const build = deps.buildReverseDependencies;
  expect(runCardPipeline({ ...approved, previous }).canHandoff).toBe(true);
  const planner = vi.spyOn(incremental, "planAndExecuteIncremental");
  vi.spyOn(deps, "buildReverseDependencies").mockImplementation((archives, members) => {
    const edges = build(archives, members);
    // Only corrupt matrix resolution over the incremental planner output.
    if (!members || archives !== planner.mock.results[0]?.value?.archives) return edges;
    return edges.map((edge): ReverseDependencyEdge =>
      edge.factKind === "predicate" &&
      edge.factKey === "retreat_cost" &&
      edge.readerSlotKey === "15283:E:1" &&
      edge.readerRef === "E1351"
        ? { ...edge, readerRef: "D1588" }
        : edge,
    );
  });
  const faulty = runCardPipeline({ ...approved, previous });
  vi.restoreAllMocks();
  expect(faulty.reverseDependencies).toHaveLength(full.reverseDependencies.length);
  expect(faulty.catalog).toEqual(full.catalog);
  const report = incremental.compareFullAndIncremental(
    full.archives,
    full.reverseDependencies,
    faulty.archives,
    faulty.reverseDependencies,
  );
  expect(report.equivalent).toBe(false);
  expect(report.differences).toEqual([
    expect.stringMatching(/missing_reverse_dependency: .*E1351.*15283:E:1/),
    expect.stringMatching(/extra_reverse_dependency: .*D1588.*15283:E:1/),
  ]);
  expect(faulty.verification.differences).toEqual(report.differences);
  expect(faulty.canHandoff).toBe(false);
  expect(submit(faulty, "second")).toBe("rejected_incomplete_gates");
  expect(new AtomicHandoffStore(root).loadBatch()).toEqual(previous);
});
