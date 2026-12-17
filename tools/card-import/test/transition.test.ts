import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AtomicHandoffStore } from "../src/handoff.js";
import { normalizeLoose } from "../src/text.js";
import { buildReverseDependencies } from "../src/dependencies.js";
import { expect, it, vi } from "vitest";
import { describeTransition } from "../src/transition.js";
import { runCardPipeline } from "../src/pipeline.js";
import { DEFAULT_AUDITED_DECISIONS } from "../src/decisions.js";
import { planAndExecuteIncremental } from "../src/incremental.js";
import type { RawCardRow, SourceScopeDeclaration, NormalizedPrintArchive } from "../src/types.js";
import { attestedFixture, gxRow, insuranceRow, missingRetreatRow } from "./decision-fixtures.js";

const scope: SourceScopeDeclaration = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "full_snapshot",
  completeCredential: true,
  effectiveAt: "2026-12-16T00:00:00Z",
};
function run(rawRows: RawCardRow[], decisions = DEFAULT_AUDITED_DECISIONS) {
  return runCardPipeline({ rawRows, scope: attestedFixture(scope, rawRows), decisions });
}

it("P27 tracks exact slot and reason keys once across duplicate input, retries and retirement", () => {
  // Synthetic attacks reproduce the original slot positions and costs only.
  const row = gxRow();
  function attackRow(id: number, name: string, missing: boolean) {
    const detail = JSON.parse(row.detail_json!) as { abilityItemList: { abilityCost?: string }[] };
    const list = JSON.parse(row.list_json!) as Record<string, unknown>;
    if (missing) {
      delete detail.abilityItemList[0]!.abilityCost;
      delete detail.abilityItemList[2]!.abilityCost;
    } else detail.abilityItemList[2]!.abilityCost = "none,12";
    return {
      ...row,
      id,
      name,
      detail_json: JSON.stringify({ ...detail, id, cardName: name }),
      list_json: JSON.stringify({ ...list, id, name }),
    };
  }
  const a = attackRow(507, "阿罗拉 拉达GX", true);
  const b = attackRow(2752, "臭臭泥&阿罗拉 臭臭泥GX", false);
  const first = run([a, b]);
  const keys = first.issues.map((i) => i.issueKey).sort();
  expect(keys).toHaveLength(4);
  expect(new Set(first.issues.flatMap((i) => i.memberSlotKeys))).toEqual(
    new Set(["507:E:1", "507:E:3", "2752:E:3"]),
  );
  const fresh = describeTransition(undefined, first.archives, first.issues);
  expect(fresh.evidenceChanges).toEqual([]);
  expect(fresh.review).toEqual({ opened: keys, retained: [], retired: [] });
  const rerun = run([b, { ...a, image_url: "changed" }]);
  const retry = describeTransition(first, rerun.archives, [...rerun.issues, ...rerun.issues]);
  expect(retry.predecessorBatchId).toBe(first.manifest.batchId);
  expect(retry.evidenceChanges).toEqual([]);
  expect(retry.review).toEqual({ opened: [], retained: keys, retired: [] });
  const next = run([a, missingRetreatRow()]);
  const delta = describeTransition(first, next.archives, next.issues);
  expect(delta.review.retained).toEqual(keys.filter((k) => k.includes("507:E:")));
  expect(delta.review.retired).toEqual(keys.filter((k) => k.includes("2752:E:")));
  expect(delta.review.opened).toHaveLength(1);
  expect(delta.evidenceChanges.map((c) => c.printId)).toEqual([2752, 13927]);
  expect(delta.evidenceChanges[0]?.afterSha256).toBeNull();
  expect(delta.evidenceChanges[1]?.beforeSha256).toBeNull();
});

it("tracks decision withdrawal and changed identity independently of stable print numbers", () => {
  const first = run([gxRow(), insuranceRow()]);
  const tool = insuranceRow();
  const detail = JSON.parse(tool.detail_json!) as Record<string, unknown>;
  const next = run(
    [gxRow(), { ...tool, detail_json: JSON.stringify({ ...detail, collectionNumber: "new" }) }],
    [],
  );
  const delta = describeTransition(first, next.archives, next.issues);
  const [gx, changed] = delta.evidenceChanges;
  expect(gx?.fields.map((f) => f.path)).toEqual(
    expect.arrayContaining(["availabilityBlockers", "decisionApplications", "dataAvailability"]),
  );
  expect(gx?.beforeSha256).not.toBe(gx?.afterSha256);
  expect(changed?.fields).toContainEqual({
    path: "collectionNumber",
    before: "049/059",
    after: "new",
  });
  expect(delta.review.retired).toContain(
    first.issues.find((i) => i.code === "attack_cost_code12")!.issueKey,
  );
});

it("P31 compares a false split and a missed clause in the old and current tool forms", () => {
  const legacy = insuranceRow();
  const identity = DEFAULT_AUDITED_DECISIONS[0]!.precondition.identities![12401]!;
  const { name, ruleText, yorenCode, commodityCode, collectionNumber } = identity;
  const common = { id: 12401, cardType: "2", commodityCode, yorenCode };
  const current = {
    ...legacy,
    id: 12401,
    name,
    yoren_code: yorenCode,
    commodity_code: commodityCode,
    list_json: JSON.stringify({ ...common, name }),
    detail_json: JSON.stringify({
      ...common,
      cardName: name,
      collectionNumber,
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText,
    }),
  };
  const full = run([legacy, current]);
  // Simulate prior dictionary output locally, keeping both raw texts unchanged.
  function oldClassification(a: NormalizedPrintArchive): NormalizedPrintArchive {
    const trainer = a.trainer!;
    const raw = a.rawSlots[0]!.rawText!;
    const falseHit = a.printId === 12402;
    return {
      ...a,
      trainer: {
        ...trainer,
        matchedBoilerplateIds: falseHit ? ["obsolete_whole_body"] : [],
        hasStandardSentence: falseHit,
        proprietaryText: falseHit ? "" : raw,
        adoptedSubtype: "item",
        segments: [
          {
            role: falseHit ? "item_boilerplate" : "proprietary_body",
            rawText: raw,
            span: { start: 0, end: Array.from(raw).length },
            ...(falseHit ? { matchedRuleId: "obsolete_whole_body" } : {}),
          },
        ],
      },
    };
  }
  const archives = full.archives.map(oldClassification);
  const previous = {
    ...full,
    archives,
    identities: { ...full.identities, confirmedBatchId: "confirmed-after-rollback" },
    reverseDependencies: buildReverseDependencies(archives),
    archiveById: new Map(archives.map((a) => [a.printId, a])),
  };
  const inc = planAndExecuteIncremental({
    previous,
    nextSnapshot: full.snapshot,
    decisions: full.decisions,
    rulesOrDictionaryChanged: true,
  });
  expect(inc.changes.fullRebuildReasons).toEqual(["rules_or_dictionary_changed"]);
  expect(inc.changes.recomputedPrintIds).toEqual([12401, 12402]);
  expect(inc.archives).toEqual(full.archives);
  const delta = describeTransition(previous, inc.archives, inc.issues);
  expect(delta.predecessorBatchId).toBe("confirmed-after-rollback");
  expect(delta.evidenceChanges.map((c) => c.printId)).toEqual([12401, 12402]);
  for (const c of delta.evidenceChanges) {
    const legacyForm = c.printId === 12402;
    expect(c.fields.map((f) => f.path)).toEqual([
      "trainer.body",
      "trainer.classification",
      "trainer.segments",
    ]);
    expect(c.fields[1]?.before).toMatchObject({
      adoptedSubtype: "item",
      matchedBoilerplateIds: legacyForm ? ["obsolete_whole_body"] : [],
    });
    expect(c.fields[1]?.after).toMatchObject({
      adoptedSubtype: "pokemon_tool",
      matchedBoilerplateIds: expect.arrayContaining([
        legacyForm ? "tool_legacy_attach" : "tool_new_usage",
      ]),
    });
    expect(c.fields[2]?.after).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: legacyForm ? "legacy_tool_attach_boilerplate" : "new_tool_boilerplate",
          span: legacyForm ? { start: 0, end: 47 } : expect.any(Object),
        }),
      ]),
    );
  }
});

it("P31 automatically rebuilds both dictionary domains from a confirmed predecessor and keeps the old receipt readable", async () => {
  function stadium(
    id: number,
    name: string,
    yorenCode: string,
    commodityCode: string,
    ruleText: string,
  ): RawCardRow {
    const shared = { id, cardType: "2", yorenCode, commodityCode };
    return {
      id,
      name,
      yoren_code: yorenCode,
      commodity_code: commodityCode,
      card_type: "2",
      image_url: null,
      cdn_image_url: null,
      local_image_path: null,
      updated_at: null,
      list_json: JSON.stringify({ ...shared, name }),
      detail_json: JSON.stringify({
        ...shared,
        cardName: name,
        trainerType: "3",
        trainerTypeText: "竞技场",
        ruleText,
      }),
    };
  }
  const park =
    "双方所有宝可梦，不会陷入【混乱】状态，已经处于的【混乱】状态，也全部恢复。\n\n在自己的回合，只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。";
  const rawRows = [
    stadium(
      246,
      "月轮祭坛",
      "Y53",
      "CSM1aC",
      "身上附有【超】或【恶】能量的双方所有宝可梦，【撤退】所需能量各减少2个。|在自己的回合只可以将1张竞技场卡放到战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ),
    stadium(
      10888,
      "乐园度假地",
      "Y1148",
      "PROMO22",
      "双方所有「可达鸭」的【撤退】所需能量，各减少1个。\n\n在自己的回合，可以将1张竞技场卡放于战斗场旁。如果有别的竞技场卡被放于场上的话，则将此卡放于弃牌区。无法将同名的竞技场卡放于场上。",
    ),
    stadium(10912, "平和公园", "Y1153", "PROMO3", park),
  ];
  const input = { rawRows, scope: attestedFixture(scope, rawRows), purpose: "formal" as const };
  const root = mkdtempSync(join(tmpdir(), "opd-dictionary-"));
  const confirmedAt = "2026-12-16T01:00:00Z";
  try {
    // Load a separate module graph for the old release. Keep the current
    // dictionary and the current store's verification registry untouched.
    vi.resetModules();
    const { TRAINER_BOILERPLATE_DICTIONARY: dict } = await import("../src/trainer.js");
    const { runCardPipeline: oldRun } = await import("../src/pipeline.js");
    const { AtomicHandoffStore: OldStore } = await import("../src/handoff.js");
    const isolated = dict as Array<(typeof dict)[number]>;
    const original = [...isolated];
    try {
      // Old release missed form 2 and mistook all of 10912 for a common clause.
      isolated.splice(
        isolated.findIndex((d) => d.id === "stadium_v2"),
        1,
      );
      const i = isolated.findIndex((d) => d.id === "stadium_v3");
      isolated[i] = {
        ...isolated[i]!,
        id: "stadium_obsolete",
        normalizedForms: [normalizeLoose(park)],
      };
      const first = oldRun(input);
      expect(
        new OldStore(root).confirmHandoff({
          result: first,
          handoffId: "old",
          expectedPredecessorBatchId: null,
          confirmedAt,
        }).status,
      ).toBe("confirmed");
    } finally {
      isolated.splice(0, isolated.length, ...original);
    }
    const store = new AtomicHandoffStore(root);
    const previous = store.loadBatch();
    const old = store.openReadHandle()!;
    expect(previous.archives.map((a) => a.trainer?.matchedBoilerplateIds)).toEqual([
      ["stadium_v1"],
      [],
      ["stadium_obsolete"],
    ]);
    expect(previous.archiveById.get(10912)?.trainer?.missingProprietaryBody).toBe(true);
    const next = runCardPipeline({ ...input, previous });
    expect(next.identities.sourceSnapshotId).toBe(previous.identities.sourceSnapshotId);
    expect(next.dictionaryDigest).not.toBe(previous.dictionaryDigest);
    expect(next.identities.targetMaterialId).not.toBe(previous.identities.targetMaterialId);
    expect(next.verification.changeSet?.fullRebuildReasons).toEqual([
      "rules_or_dictionary_changed",
    ]);
    expect(next.verification.recomputed).toEqual([246, 10888, 10912]);
    expect(next.verification.reused).toEqual([]);
    expect(next.archives.map((a) => a.trainer?.matchedBoilerplateIds)).toEqual([
      ["stadium_v1"],
      ["stadium_v2"],
      ["stadium_v3"],
    ]);
    expect(next.archiveById.get(10912)?.trainer?.missingProprietaryBody).toBe(false);
    const transition = next.verification.transition;
    expect(transition.predecessorBatchId).toBe(old.batchId);
    expect(transition.evidenceChanges.map((c) => c.printId)).toEqual([10888, 10912]);
    for (const c of transition.evidenceChanges)
      expect(c.fields.map((f) => f.path)).toEqual(
        expect.arrayContaining(["trainer.segments", "trainer.classification"]),
      );
    expect(
      store.confirmHandoff({
        result: next,
        handoffId: "new",
        expectedPredecessorBatchId: old.batchId,
        confirmedAt,
      }).status,
    ).toBe("confirmed");
    const reopened = new AtomicHandoffStore(root);
    expect(reopened.loadBatch().verification.transition).toEqual(transition);
    expect(reopened.openReadHandle(old.batchId)?.archives).toEqual(old.archives);
    expect(old.archives[1]?.trainer?.matchedBoilerplateIds).toEqual([]);
  } finally {
    vi.resetModules();
    rmSync(root, { recursive: true, force: true });
  }
});
