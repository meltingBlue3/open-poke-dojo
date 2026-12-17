import fs from "node:fs";
import os from "node:os";
import {
  attestedFixture,
  gxRow,
  insuranceRow,
  insuranceSubtype,
  missingRetreatRow,
} from "./decision-fixtures.js";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  AtomicHandoffStore,
  classifyAndSegmentTrainer,
  compareFullAndIncremental,
  DEFAULT_AUDITED_DECISIONS,
  freezeSourceSnapshot,
  lineBreakSearchKey,
  planAndExecuteIncremental,
  runCardPipeline,
  type CorrectionDecision,
  type RawCardRow,
  type SourceScopeDeclaration,
} from "../src/index.js";

const BASE_SCOPE: SourceScopeDeclaration = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "full_snapshot",
  completeCredential: true,
  effectiveAt: "2026-12-16T00:00:00Z",
};

function makeRow(
  id: number,
  name: string,
  cardType: "1" | "2" | "3",
  detailOverrides: Record<string, unknown> = {},
  rowOverrides: Partial<RawCardRow> = {},
  listOverrides: Record<string, unknown> = {},
): RawCardRow {
  const commodityCode = rowOverrides.commodity_code ?? "TESTSET";
  const yorenCode = rowOverrides.yoren_code ?? `Y${id}`;
  const detail: Record<string, unknown> = {
    id,
    cardName: name,
    cardType,
    commodityCode,
    yorenCode,
    ...(cardType === "1"
      ? {
          hp: 60,
          attribute: "1",
          evolveText: "基础",
          retreatCost: 1,
          abilityItemList: [
            { abilityName: "撞击", abilityText: "none", abilityCost: "11", abilityDamage: "20" },
          ],
        }
      : {}),
    ...detailOverrides,
  };
  const list: Record<string, unknown> = {
    id,
    name,
    cardType,
    commodityCode,
    yorenCode,
    ...listOverrides,
  };
  return {
    id,
    name,
    yoren_code: yorenCode,
    card_type: cardType,
    commodity_code: commodityCode,
    image_url: `https://example.com/${id}.png`,
    cdn_image_url: `https://cdn.example.com/${id}.png`,
    list_json: JSON.stringify(list),
    detail_json: JSON.stringify(detail),
    updated_at: "2026-12-16T00:00:00Z",
    local_image_path: `/tmp/${id}.png`,
    ...rowOverrides,
  };
}

describe("Spec 13 Acceptance Samples P01–P40", () => {
  // === 4.1 Source, Extraction & Identity (P01–P12) ===

  it("P01: detects deleted+duplicated print even when total row count is unchanged", () => {
    const a = makeRow(1, "基本草能量", "3", {
      energyType: "1",
      energyTypeText: "基本能量",
      attribute: "1",
    });
    const b = makeRow(2, "基本火能量", "3", {
      energyType: "1",
      energyTypeText: "基本能量",
      attribute: "2",
    });
    const res = runCardPipeline({ rawRows: [a, a], scope: BASE_SCOPE });
    expect(res.batchIntegrity).toBe("invalid_stopped");
    expect(res.canHandoff).toBe(false);
    expect(res.snapshot.batchBlockingErrors.some((e) => e.includes("duplicate_print_id"))).toBe(
      true,
    );
    expect(res.snapshot.digests.printIdsSha256).not.toBe(
      runCardPipeline({ rawRows: [a, b], scope: BASE_SCOPE }).snapshot.digests.printIdsSha256,
    );
  });

  it("P02: swapping slice delivery order produces identical target archives and slot ordering", () => {
    const r1 = makeRow(10, "小火龙", "1", {}, { sliceId: "s1" });
    const r2 = makeRow(20, "杰尼龟", "1", {}, { sliceId: "s2" });
    const scope: SourceScopeDeclaration = { ...BASE_SCOPE, expectedSliceIds: ["s1", "s2"] };
    const forward = runCardPipeline({ rawRows: [r1, r2], scope });
    const reversed = runCardPipeline({ rawRows: [r2, r1], scope });
    expect(forward.manifest.digests).toEqual(reversed.manifest.digests);
    expect(forward.archives.map((a) => a.printId)).toEqual([10, 20]);
    expect(reversed.archives.map((a) => a.printId)).toEqual([10, 20]);
  });

  it("P03: blocks list-A paired with detail-B cross-location identity mismatch", () => {
    const mismatched = makeRow(100, "皮卡丘", "1", { id: 200, cardName: "妙蛙种子" });
    const res = runCardPipeline({ rawRows: [mismatched], scope: BASE_SCOPE });
    expect(res.batchIntegrity).toBe("invalid_stopped");
    const arch = res.archiveById.get(100)!;
    expect(arch.dataAvailability).toBe("review_or_reject_only");
    expect(arch.findings.some((f) => f.code === "cross_location_mismatch")).toBe(true);
  });

  it("P04: changing display-only URL or local path keeps rule facts & availability unchanged", () => {
    const base = makeRow(209, "伊布", "1");
    const displayChanged = makeRow(
      209,
      "伊布",
      "1",
      {},
      { local_image_path: "/other/path/209.png", image_url: "https://new.example.com/209.png" },
    );
    const r1 = runCardPipeline({ rawRows: [base], scope: BASE_SCOPE });
    const r2 = runCardPipeline({ rawRows: [displayChanged], scope: BASE_SCOPE });
    expect(r1.snapshot.digests.sevenColumnSha256).toBe(r2.snapshot.digests.sevenColumnSha256);
    expect(r1.manifest.digests.candidateArchiveSha256).toBe(
      r2.manifest.digests.candidateArchiveSha256,
    );
  });

  it("P05: changing only HP on 209 keeps 09-projection equal while seven-column digest & rule facts change", () => {
    const hp60 = makeRow(209, "伊布", "1", { hp: 60 });
    const hp70 = makeRow(209, "伊布", "1", { hp: 70 });
    const r1 = runCardPipeline({ rawRows: [hp60], scope: BASE_SCOPE });
    const r2 = runCardPipeline({ rawRows: [hp70], scope: BASE_SCOPE });
    expect(r1.snapshot.digests.printIdsSha256).toBe(r2.snapshot.digests.printIdsSha256);
    expect(r1.snapshot.digests.projection09Sha256).toBe(r2.snapshot.digests.projection09Sha256);
    expect(r1.snapshot.digests.sevenColumnSha256).not.toBe(r2.snapshot.digests.sevenColumnSha256);
    expect(r1.archiveById.get(209)!.baseFacts.hp).toBe(60);
    expect(r2.archiveById.get(209)!.baseFacts.hp).toBe(70);
  });

  it("P06: preserves five distinct missingness/zero/sentinel states without collapsing them", () => {
    const missingKey = makeRow(1, "A", "1", {
      abilityItemList: [{ abilityName: "a", abilityText: "t", abilityDamage: "10" }],
    });
    const emptyStr = makeRow(2, "B", "1", {
      abilityItemList: [
        { abilityName: "a", abilityText: "t", abilityCost: "", abilityDamage: "10" },
      ],
    });
    const explicitZero = makeRow(3, "C", "1", { retreatCost: 0 });
    const wholeSentinel = makeRow(4, "D", "1", {
      abilityItemList: [
        { abilityName: "a", abilityText: "t", abilityCost: "none", abilityDamage: "10" },
      ],
    });
    const mixedSentinel = makeRow(5, "E", "1", {
      abilityItemList: [
        { abilityName: "a", abilityText: "t", abilityCost: "none,12", abilityDamage: "10" },
      ],
    });

    const res = runCardPipeline({
      rawRows: [missingKey, emptyStr, explicitZero, wholeSentinel, mixedSentinel],
      scope: BASE_SCOPE,
    });
    expect(res.archiveById.get(1)!.rawSlots[0]!.cost!.missingness).toBe("missing_key");
    expect(res.archiveById.get(2)!.rawSlots[0]!.cost!.missingness).toBe("empty_or_whitespace");
    expect(res.archiveById.get(3)!.baseFacts.retreatMissingness).toBe("explicit_zero");
    expect(res.archiveById.get(3)!.baseFacts.retreatCost).toBe(0);
    expect(res.archiveById.get(4)!.rawSlots[0]!.cost!.missingness).toBe("sentinel");
    expect(res.archiveById.get(5)!.rawSlots[0]!.cost!.hasMixedSentinel).toBe(true);
    expect(res.archiveById.get(5)!.rawSlots[0]!.cost!.parseComplete).toBe(false);
  });

  it("P07: preserves case distinction between legacy EX (21782) and new ex (22524)", () => {
    const oldEx = makeRow(
      21782,
      "盖诺赛克特EX",
      "1",
      { ruleText: "当宝可梦EX【昏厥】时，对手将拿取2张奖赏卡。" },
      {},
      { nameSamePokemonId: "3243" },
    );
    const newEx = makeRow(
      22524,
      "盖诺赛克特ex",
      "1",
      { pokemonType: "11", ruleText: "当宝可梦ex【昏厥】时，对手将拿取2张奖赏卡。" },
      {},
      { nameSamePokemonId: "3243" },
    );
    const res = runCardPipeline({ rawRows: [oldEx, newEx], scope: BASE_SCOPE });
    expect(res.archiveById.get(21782)!.looseName).not.toBe(res.archiveById.get(22524)!.looseName);
    expect(res.catalog.totalRawNames).toBe(2);
    expect(res.catalog.totalLooseNames).toBe(2);
  });

  it("P08: loose search groups U+200C name (22155) with normal name (16340) while keeping raw names separate", () => {
    const a = makeRow(16340, "订购箱", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText: "效果A|在自己的回合可以使用任意张物品卡。",
    });
    const b = makeRow(22155, "\u200c订购箱", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText: "效果A|在自己的回合可以使用任意张物品卡。",
    });
    const res = runCardPipeline({ rawRows: [a, b], scope: BASE_SCOPE });
    expect(res.catalog.totalRawNames).toBe(2);
    expect(res.catalog.totalLooseNames).toBe(1);
    expect(res.archiveById.get(16340)!.looseName).toBe(res.archiveById.get(22155)!.looseName);
    expect(res.archiveById.get(22155)!.rawName.startsWith("\u200c")).toBe(true);
  });

  it("P09: same commodity+collectionNumber (135 & 336) keeps distinct ability slots separate", () => {
    const p135 = makeRow(
      135,
      "卡A",
      "1",
      {
        collectionNumber: "035/151",
        cardFeatureItemList: [{ featureName: "特性甲", featureDesc: "描述甲" }],
      },
      { commodity_code: "CSM1aC" },
    );
    const p336 = makeRow(
      336,
      "卡B",
      "1",
      {
        collectionNumber: "035/151",
        cardFeatureItemList: [{ featureName: "特性乙", featureDesc: "描述乙" }],
      },
      { commodity_code: "CSM1aC" },
    );
    const res = runCardPipeline({ rawRows: [p135, p336], scope: BASE_SCOPE });
    expect(res.catalog.byKind.F.distinctCatalogKeys).toBe(2);
  });

  it("P10: keeps literal \\n (141) distinct from real newline (3645) in raw/catalog views", () => {
    const p141 = makeRow(141, "诅咒娃娃GX", "1", {
      cardFeatureItemList: [{ featureName: "暗影移行", featureDesc: "第一行\\n第二行" }],
    });
    const p3645 = makeRow(3645, "诅咒娃娃GX", "1", {
      cardFeatureItemList: [{ featureName: "暗影移行", featureDesc: "第一行\n第二行" }],
    });
    const res = runCardPipeline({ rawRows: [p141, p3645], scope: BASE_SCOPE });
    expect(res.catalog.byKind.F.distinctCatalogKeys).toBe(2);
    expect(lineBreakSearchKey(res.archiveById.get(141)!.rawSlots[1]!.rawText!)).toBe(
      lineBreakSearchKey(res.archiveById.get(3645)!.rawSlots[1]!.rawText!),
    );
  });

  it("P11: detects dropped cross-category ability on Fossil trainer (13066) or 3rd V-UNION ability (7566)", () => {
    const fossil = makeRow(13066, "古老的根状化石", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      hp: 60,
      ruleText: "作为宝可梦放于场上。|在自己的回合可以使用任意张物品卡。",
      cardFeatureItemList: [{ featureName: "化石特性", featureDesc: "免伤" }],
    });
    const fossilDropped = makeRow(13066, "古老的根状化石", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      hp: 60,
      ruleText: "作为宝可梦放于场上。|在自己的回合可以使用任意张物品卡。",
      cardFeatureItemList: [],
    });
    const rFull = runCardPipeline({ rawRows: [fossil], scope: BASE_SCOPE });
    const rDrop = runCardPipeline({ rawRows: [fossilDropped], scope: BASE_SCOPE });
    expect(rFull.catalog.byKind.F.slotRefs).toBe(1);
    expect(rFull.catalog.byKind.T.slotRefs).toBe(1);
    expect(rDrop.catalog.byKind.F.slotRefs).toBe(0);
    expect(rFull.manifest.digests.candidateArchiveSha256).not.toBe(
      rDrop.manifest.digests.candidateArchiveSha256,
    );
  });

  it("P12: preserves raw attack slot order and detects reordered slots", () => {
    const atkA = {
      abilityName: "招式甲",
      abilityText: "文甲",
      abilityCost: "11",
      abilityDamage: "10",
    };
    const atkB = {
      abilityName: "招式乙",
      abilityText: "文乙",
      abilityCost: "11,11",
      abilityDamage: "30",
    };
    const r1 = runCardPipeline({
      rawRows: [makeRow(50, "测试兽", "1", { abilityItemList: [atkA, atkB] })],
      scope: BASE_SCOPE,
    });
    const r2 = runCardPipeline({
      rawRows: [makeRow(50, "测试兽", "1", { abilityItemList: [atkB, atkA] })],
      scope: BASE_SCOPE,
    });
    expect(r1.archiveById.get(50)!.rawSlots.map((s) => `${s.originalOrder}:${s.rawName}`)).toEqual([
      "1:招式甲",
      "2:招式乙",
    ]);
    expect(r2.archiveById.get(50)!.rawSlots.map((s) => `${s.originalOrder}:${s.rawName}`)).toEqual([
      "1:招式乙",
      "2:招式甲",
    ]);
    expect(r1.manifest.digests.candidateArchiveSha256).not.toBe(
      r2.manifest.digests.candidateArchiveSha256,
    );
  });

  // === 4.2 Fields, Boilerplate & Data Risks (P13–P27) ===

  it("P13: recognizes uppercase NONE sentinel in abilityText (15283) without stripping real names containing NONE", () => {
    const onix = makeRow(15283, "大岩蛇", "1", {
      abilityItemList: [
        {
          abilityName: "岩石投掷",
          abilityText: "翻看牌库",
          abilityCost: "11,11",
          abilityDamage: "80×",
        },
        {
          abilityName: "撞击",
          abilityText: "NONE",
          abilityCost: "6,6,11,11",
          abilityDamage: "100",
        },
      ],
    });
    const realName = makeRow(15284, "NONEXIST", "1", {
      abilityItemList: [
        {
          abilityName: "NONEWAVE",
          abilityText: "真实效果",
          abilityCost: "11",
          abilityDamage: "30",
        },
      ],
    });
    const res = runCardPipeline({ rawRows: [onix, realName], scope: BASE_SCOPE });
    const onixSlots = res.archiveById.get(15283)!.rawSlots;
    expect(onixSlots[0]!.kind).toBe("E");
    expect(onixSlots[1]!.kind).toBe("D");
    expect(onixSlots[1]!.sentinelRaw).toBe("NONE");
    expect(onixSlots[1]!.textlessSubtype).toBe("numeric_with_cost");
    expect(res.archiveById.get(15284)!.rawSlots[0]!.kind).toBe("E");
    expect(res.archiveById.get(15284)!.rawSlots[0]!.rawName).toBe("NONEWAVE");
  });

  it("P14: flags trailing comma (770) and mixed none,12 (2752) without charging partial codes", () => {
    const p770 = makeRow(770, "测试770", "1", {
      abilityItemList: [
        { abilityName: "招770", abilityText: "效果", abilityCost: "2,11,", abilityDamage: "50" },
      ],
    });
    const p2752 = makeRow(2752, "测试2752", "1", {
      abilityItemList: [
        { abilityName: "招2752", abilityText: "效果", abilityCost: "none,12", abilityDamage: "50" },
      ],
    });
    const res = runCardPipeline({ rawRows: [p770, p2752], scope: BASE_SCOPE });
    expect(res.archiveById.get(770)!.rawSlots[0]!.cost!.hasTrailingEmpty).toBe(true);
    expect(res.archiveById.get(770)!.dataAvailability).toBe("review_or_reject_only");
    const f2752 = res.archiveById.get(2752)!.findings.map((f) => f.code);
    expect(f2752).toContain("attack_cost_malformed");
    expect(f2752).toContain("attack_cost_code12");
  });

  it("P15: E0766 cost-12 decision resolves scoped prints only and does NOT spill over to another code-12 card", () => {
    const scoped = gxRow();
    const other = makeRow(9999, "其他GX", "1", {
      abilityItemList: [
        {
          abilityName: "未知GX",
          abilityText: "效果",
          abilityCost: "6,6,11,12",
          abilityDamage: "150",
        },
      ],
    });
    const res = runCardPipeline({
      rawRows: [scoped, other],
      scope: BASE_SCOPE,
      decisions: DEFAULT_AUDITED_DECISIONS,
    });
    expect(res.archiveById.get(1716)!.dataAvailability).toBe("ready_for_authoring");
    expect(res.archiveById.get(9999)!.dataAvailability).toBe("review_or_reject_only");
    expect(res.archiveById.get(9999)!.findings.some((f) => f.code === "attack_cost_code12")).toBe(
      true,
    );
  });

  it("P16: flags missing cost on attack-form VSTAR power (10948) while accepting feature-form VSTAR power without cost", () => {
    const atkPower = makeRow(10948, "某VSTAR", "1", {
      pokemonType: "3",
      skills: [
        { related: "vstar", type: "ability", name: "星耀攻击", desc: "伤害", damage: "70×" },
      ],
    });
    const featPower = makeRow(9286, "叶伊布VSTAR", "1", {
      pokemonType: "3",
      skills: [{ related: "vstar", type: "feature", name: "星耀常春藤", desc: "换位" }],
    });
    const res = runCardPipeline({ rawRows: [atkPower, featPower], scope: BASE_SCOPE });
    expect(
      res.archiveById.get(10948)!.findings.some((f) => f.code === "vstar_attack_missing_cost"),
    ).toBe(true);
    expect(
      res.archiveById.get(9286)!.findings.some((f) => f.code === "vstar_attack_missing_cost"),
    ).toBe(false);
    expect(res.archiveById.get(9286)!.dataAvailability).toBe("ready_for_authoring");
  });

  it("P17: distinguishes missing VSTAR skills (10205), native VSTAR power (10234), and Seal Stone granted power (11000)", () => {
    const missing = makeRow(10205, "洗翠 黏美龙VSTAR", "1", { pokemonType: "3", skills: [] });
    const native = makeRow(10234, "洗翠 黏美龙VSTAR", "1", {
      pokemonType: "3",
      skills: [{ related: "vstar", type: "feature", name: "润泽星耀", desc: "全回复" }],
    });
    const sealStone = makeRow(11000, "森林封印石", "2", {
      trainerType: "4",
      trainerTypeText: "宝可梦道具",
      ruleText:
        "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。|身上放有这张卡牌的「宝可梦V」，可以使用这个【VSTAR】力量。 \n\n[特性] 星耀炼金术\n在自己的回合可以使用。选择自己牌库中任意1张卡牌，加入手牌。并重洗牌库。[对战中，己方的【VSTAR】力量只能使用1次。]|在自己的回合可以使用任意张物品卡。",
    });
    const res = runCardPipeline({ rawRows: [missing, native, sealStone], scope: BASE_SCOPE });
    expect(
      res.archiveById.get(10205)!.findings.some((f) => f.code === "vstar_missing_native_power"),
    ).toBe(true);
    expect(res.catalog.byKind.V.slotRefs).toBe(1); // Only 10234 counts as native V slot!
    expect(res.archiveById.get(11000)!.grantedPowers).toHaveLength(1);
    expect(res.archiveById.get(11000)!.grantedPowers[0]!.powerKind).toBe("vstar_feature");
  });

  it("P18: basic energy name-derivation vs conflicting attribute vs special energy raw body", () => {
    const deriveBasic = makeRow(101, "基本火能量", "3", {
      energyType: "1",
      energyTypeText: "基本能量",
    });
    const conflictBasic = makeRow(102, "基本火能量", "3", {
      energyType: "1",
      energyTypeText: "基本能量",
      attribute: "3", // Water conflicts with Fire name!
    });
    const special = makeRow(103, "喷射能量", "3", {
      energyType: "2",
      energyTypeText: "特殊能量",
      ruleText: "只要这张卡附于宝可梦身上，视为提供1个【无】能量。",
    });
    const res = runCardPipeline({
      rawRows: [deriveBasic, conflictBasic, special],
      scope: BASE_SCOPE,
    });
    expect(res.archiveById.get(101)!.baseFacts.attributeSource).toBe("basic_energy_name_map");
    expect(res.archiveById.get(101)!.baseFacts.attributeCode).toBe(2);
    expect(res.archiveById.get(102)!.baseFacts.attributeSource).toBe("conflict");
    expect(res.archiveById.get(102)!.dataAvailability).toBe("review_or_reject_only");
    expect(res.archiveById.get(103)!.baseFacts.attributeSource).toBe("missing");
    expect(res.archiveById.get(103)!.rawSlots[0]!.kind).toBe("N");
  });

  it("P19: distinguishes explicit zero retreat (214) vs missing retreat (13927), and additive weakness (21775) vs partial weakness (18964)", () => {
    const p214 = makeRow(214, "旋转洛托姆", "1", { retreatCost: 0 });
    const p13927 = makeRow(13927, "缺撤退", "1");
    const d13927 = JSON.parse(p13927.detail_json!) as Record<string, unknown>;
    delete d13927["retreatCost"];
    const p13927Fixed: RawCardRow = { ...p13927, detail_json: JSON.stringify(d13927) };
    const p21775 = makeRow(21775, "加弱点", "1", { weaknessType: "2", weaknessFormula: "+20" });
    const p18964 = makeRow(18964, "缺公式", "1", { weaknessType: "2" });

    const res = runCardPipeline({
      rawRows: [p214, p13927Fixed, p21775, p18964],
      scope: BASE_SCOPE,
    });
    expect(res.archiveById.get(214)!.baseFacts.retreatMissingness).toBe("explicit_zero");
    expect(res.archiveById.get(214)!.dataAvailability).toBe("ready_for_authoring");
    expect(res.archiveById.get(13927)!.baseFacts.retreatMissingness).toBe("missing_key");
    expect(res.archiveById.get(13927)!.dataAvailability).toBe("review_or_reject_only");
    expect(res.archiveById.get(21775)!.baseFacts.weaknessPairStatus).toBe("complete");
    expect(res.archiveById.get(18964)!.baseFacts.weaknessPairStatus).toBe("partial_anomaly");
    expect(res.archiveById.get(18964)!.dataAvailability).toBe("review_or_reject_only");
  });

  it("P20: identifies TAG TEAM via ruleText fallback (21787) and multi-token ACE SPEC (7,9)", () => {
    const p21787 = makeRow(21787, "喷火龙&尾立GX", "1", {
      pokemonType: "4",
      ruleText: "当TAG TEAM【昏厥】时，对手将拿取3张奖赏卡。",
    });
    const drum = makeRow(20001, "觉醒战鼓", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      specialCard: "7,9",
      ruleText: "每只古代抽1张。|在自己的回合可以使用任意张物品卡。",
    });
    const res = runCardPipeline({ rawRows: [p21787, drum], scope: BASE_SCOPE });
    expect(res.archiveById.get(21787)!.ruleSignals.map((s) => s.id)).toEqual(["R06"]);
    expect(
      res.archiveById
        .get(20001)!
        .ruleSignals.map((s) => s.id)
        .sort(),
    ).toEqual(["R11", "R13"]);
  });

  it("P21: audits multi-text parent display vs representative print mismatch without overwriting member text", () => {
    const matrix09Path = path.resolve(
      import.meta.dirname,
      "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
    );
    const cov = JSON.parse(fs.readFileSync(matrix09Path, "utf8")) as {
      rows: { id: string; p: number; t: string }[];
      variants: { id: string; t: string; f: number }[];
      printIndex: [number, string, string, string[], string[], string[], string | null][];
    };
    const t0297 = cov.rows.find((r) => r.id === "T0297")!;
    const p881 = cov.printIndex.find((e) => e[0] === 881)!;
    expect(t0297.p).toBe(881);
    expect(p881[3]).toContain("T0297.2");
    const v2 = cov.variants.find((v) => v.id === "T0297.2")!;
    expect(v2.t).not.toBe(t0297.t);
    const wrong = makeRow(881, "高级球", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText: t0297.t + "|在自己的回合可以使用任意张物品卡。",
    });
    const result = runCardPipeline({ rawRows: [wrong], scope: BASE_SCOPE, matrix09Path });
    const member = result.matrix09Check!.slotMembers["881:T:1"]!;
    expect(member.expectedId).toEqual("T0297.2");
    expect(member.memberId).toBeNull();
    expect(member.differences.length).toBeGreaterThan(0);
    expect(result.gates.find((g) => g.gate === "archive")!.passed).toBe(false);
  });

  it("P22: handles 4 tool patterns (12402 reclass+glued, 12401 reclass-only, 12471 glued-only, 11000 standalone+grant)", () => {
    const attach =
      "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。";
    const itemEnd = "在自己的回合可以使用任意张物品卡。";
    const newToolEnd =
      "在自己的回合可以将任意张宝可梦道具卡，放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。";

    const r12402 = classifyAndSegmentTrainer(
      `${attach}\n附有这张卡的宝可梦使用招式，由自己因招式的伤害或效果而抛硬币并出现反面时，在自己的回合结束时，从自己的牌库上方抽取3张卡牌。\n\n${itemEnd}`,
      "1",
      "物品",
    );
    expect(r12402.adoptedSubtype).toBe("pokemon_tool");
    expect(r12402.reclassifiedFromRaw).toBe(true);
    expect(r12402.hasGluedLegacyToolPrefix).toBe(true);
    expect(r12402.segments.map((s) => s.rawText).join("")).toContain(attach);

    const r12401 = classifyAndSegmentTrainer(`学习装置正文|${newToolEnd}`, "1", "物品");
    expect(r12401.adoptedSubtype).toBe("pokemon_tool");
    expect(r12401.reclassifiedFromRaw).toBe(true);
    expect(r12401.hasGluedLegacyToolPrefix).toBe(false);

    const r12471 = classifyAndSegmentTrainer(
      `${attach}\n粗硬头盔正文\n${itemEnd}`,
      "4",
      "宝可梦道具",
    );
    expect(r12471.adoptedSubtype).toBe("pokemon_tool");
    expect(r12471.reclassifiedFromRaw).toBe(false);
    expect(r12471.hasGluedLegacyToolPrefix).toBe(true);

    const r11000 = classifyAndSegmentTrainer(
      `${attach}|身上放有这张卡牌的「宝可梦V」，可以使用这个【VSTAR】力量。\n\n[特性] 星耀炼金术\n在自己的回合可以使用。[对战中，己方的【VSTAR】力量只能使用1次。]|${itemEnd}`,
      "4",
      "宝可梦道具",
    );
    expect(r11000.adoptedSubtype).toBe("pokemon_tool");
    expect(r11000.reclassifiedFromRaw).toBe(false);
    expect(r11000.hasGluedLegacyToolPrefix).toBe(false);
  });

  it("P23: does not misclassify or truncate proprietary text merely quoting boilerplate words", () => {
    const res = classifyAndSegmentTrainer(
      "对手下回合无法使用写着「在自己的回合可以使用任意张物品卡。」的卡牌。|在自己的回合只可以使用1张支援者卡。",
      "2",
      "支援者",
    );
    expect(res.adoptedSubtype).toBe("supporter");
    expect(res.conflicts).toHaveLength(0);
    expect(res.proprietaryText).toContain("在自己的回合可以使用任意张物品卡。");
  });

  it("P24: preserves mid-text ◇ Prism Star rule block (579 黑市◇) separately from stadium boilerplate", () => {
    const raw =
      "黑市效果正文。|在1副卡组中只能放入1张同名的◇（棱镜之星）卡。这张卡牌不会被放入弃牌区，而会被放入放逐区。|在自己的回合只可以将1张竞技场卡放到战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。";
    const res = classifyAndSegmentTrainer(raw, "3", "竞技场");
    expect(res.adoptedSubtype).toBe("stadium");
    expect(res.hasPrismStarBlock).toBe(true);
    expect(res.proprietaryText).toBe("黑市效果正文。");
    expect(res.segments.map((s) => s.rawText).join("")).toBe(raw);
  });

  it("P25: separates missing-boilerplate (21287), boilerplate-only empty body (10297), and unclassified (21765)", () => {
    const p21287 = makeRow(21287, "高级球", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText: '丢弃2张手牌检索宝可梦。"',
    });
    const p10297 = makeRow(10297, "洗翠的沉重球", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText: "在自己的回合可以使用任意张物品卡。",
    });
    const p21765 = makeRow(21765, "小霞", "2", {
      trainerType: "99",
      trainerTypeText: " ",
      ruleText: "抛硬币直到反面。",
    });
    const res = runCardPipeline({ rawRows: [p21287, p10297, p21765], scope: BASE_SCOPE });
    expect(res.archiveById.get(21287)!.trainer!.adoptedSubtype).toBe("item");
    expect(res.archiveById.get(21287)!.trainer!.hasStandardSentence).toBe(false);
    expect(res.archiveById.get(21287)!.trainer!.missingProprietaryBody).toBe(false);
    expect(res.archiveById.get(21287)!.dataAvailability).toBe("review_or_reject_only");

    expect(res.archiveById.get(10297)!.trainer!.adoptedSubtype).toBe("item");
    expect(res.archiveById.get(10297)!.trainer!.missingProprietaryBody).toBe(true);
    expect(res.archiveById.get(10297)!.dataAvailability).toBe("review_or_reject_only");

    expect(res.archiveById.get(21765)!.trainer!.adoptedSubtype).toBe("unclassified");
    expect(res.archiveById.get(21765)!.dataAvailability).toBe("review_or_reject_only");
  });

  it("P26: rejects misbound historical VMAX note targeting 9799 (水水獭) while flagging 11161 (捷拉奥拉VMAX)", () => {
    const p9799 = makeRow(9799, "水水獭", "1", { pokemonType: "" });
    const p11161 = makeRow(11161, "捷拉奥拉VMAX", "1", {
      pokemonType: "2",
      ruleText: "当宝可梦VMAX【昏厥】时，对手将拿取2张奖赏卡。",
    });
    const misboundDecision: CorrectionDecision = {
      decisionId: "dec-legacy-note-9799",
      revision: 1,
      status: "approved",
      actionType: "keep_raw_and_restrict",
      scope: {
        region: "CN",
        language: "zh-CN",
        printIds: [9799],
        effectiveFrom: "2026-01-01T00:00:00Z",
        effectiveTo: null,
      },
      precondition: {
        expectedCardName: "捷拉奥拉VMAX",
        expectedCardType: "1",
        fieldPath: "detail.ruleText",
        expectedRawValue: "当宝可梦VMAX【昏厥】时，对手将拿取2张奖赏卡。",
      },
      adoptedValue: "review_vmax_reward",
      evidence: "Legacy 01 note mistakenly wrote 9799",
    };
    const res = runCardPipeline({
      rawRows: [p9799, p11161],
      scope: BASE_SCOPE,
      decisions: [misboundDecision],
    });
    expect(res.archiveById.get(9799)!.decisionApplications[0]!.outcome).toBe(
      "rejected_identity_mismatch",
    );
    expect(
      res.archiveById.get(11161)!.findings.some((f) => f.code === "vmax_reward_text_anomaly"),
    ).toBe(true);
  });

  it("P27: keeps two missing-cost slots on print 507 separate and two reasons on print 2752 separate without duplicating on rerun", () => {
    const p507 = makeRow(507, "双缺费", "1", {
      abilityItemList: [
        { abilityName: "招1", abilityText: "文1", abilityDamage: "10" },
        { abilityName: "招2", abilityText: "文2", abilityDamage: "20" },
      ],
    });
    const p2752 = makeRow(2752, "双标记", "1", {
      abilityItemList: [
        { abilityName: "招1", abilityText: "文1", abilityCost: "none,12", abilityDamage: "50" },
      ],
    });
    const r1 = runCardPipeline({ rawRows: [p507, p2752], scope: BASE_SCOPE });
    const r2 = runCardPipeline({ rawRows: [p507, p2752], scope: BASE_SCOPE });
    expect(r1.issues.filter((i) => i.memberPrintIds.includes(507))).toHaveLength(2);
    expect(r1.issues.filter((i) => i.memberPrintIds.includes(2752))).toHaveLength(2);
    expect(r1.issues.map((i) => i.issueKey)).toEqual(r2.issues.map((i) => i.issueKey));
  });

  // === 4.3 Decisions, Incremental Runs & Atomic Handoff (P28–P40) ===

  it("P28: handles unchanged reuse, upstream fix (no double-apply), and 3rd-value invalidation", () => {
    const rawOld = insuranceRow();
    const upstreamFixed = insuranceSubtype("4", "宝可梦道具");
    const thirdValue = insuranceSubtype("99", " ");

    const rReuse = runCardPipeline({ rawRows: [rawOld], scope: BASE_SCOPE });
    const rFixed = runCardPipeline({ rawRows: [upstreamFixed], scope: BASE_SCOPE });
    const rThird = runCardPipeline({ rawRows: [thirdValue], scope: BASE_SCOPE });

    expect(rReuse.archiveById.get(12402)!.decisionApplications[0]!.outcome).toBe("applied");
    expect(rFixed.archiveById.get(12402)!.decisionApplications[0]!.outcome).toBe(
      "not_needed_upstream_fixed",
    );
    expect(rThird.archiveById.get(12402)!.decisionApplications[0]!.outcome).toBe(
      "invalidated_raw_changed",
    );
  });

  it("P29: blocks conflicting decisions targeting the same print/field without picking by timestamp", () => {
    const row = missingRetreatRow();

    const decA: CorrectionDecision = {
      decisionId: "dec-a",
      revision: 1,
      status: "approved",
      actionType: "supplement_base_field",
      scope: {
        region: "CN",
        language: "zh-CN",
        printIds: [13927],
        effectiveFrom: "2026-01-01T00:00:00Z",
        effectiveTo: null,
      },
      precondition: { fieldPath: "detail.retreatCost", expectedRawValue: null },
      adoptedValue: 1,
      evidence: "source A",
    };
    const decB: CorrectionDecision = {
      ...decA,
      decisionId: "dec-b",
      adoptedValue: 2,
      evidence: "source B",
    };

    const res = runCardPipeline({ rawRows: [row], scope: BASE_SCOPE, decisions: [decA, decB] });
    expect(res.canHandoff).toBe(false);
    expect(res.gates.find((g) => g.gate === "corrections")!.passed).toBe(false);
    expect(
      res.archiveById
        .get(13927)!
        .decisionApplications.every((a) => a.outcome === "conflict_unresolved"),
    ).toBe(true);
  });

  it("P30: enforces [effectiveFrom, effectiveTo) boundaries without mutating historical batches", () => {
    const row = gxRow();
    const windowed: CorrectionDecision = {
      ...DEFAULT_AUDITED_DECISIONS[1]!,
      scope: {
        ...DEFAULT_AUDITED_DECISIONS[1]!.scope,
        effectiveFrom: "2026-06-01T00:00:00Z",
        effectiveTo: "2026-12-01T00:00:00Z",
      },
    };

    const before = runCardPipeline({
      rawRows: [row],
      scope: { ...BASE_SCOPE, effectiveAt: "2026-05-31T23:59:59Z" },
      decisions: [windowed],
    });
    const onStart = runCardPipeline({
      rawRows: [row],
      scope: { ...BASE_SCOPE, effectiveAt: "2026-06-01T00:00:00Z" },
      decisions: [windowed],
    });
    const onEnd = runCardPipeline({
      rawRows: [row],
      scope: { ...BASE_SCOPE, effectiveAt: "2026-12-01T00:00:00Z" },
      decisions: [windowed],
    });

    expect(before.archiveById.get(1716)!.decisionApplications[0]!.outcome).toBe(
      "rejected_out_of_effective_window",
    );
    expect(onStart.archiveById.get(1716)!.decisionApplications[0]!.outcome).toBe("applied");
    expect(onEnd.archiveById.get(1716)!.decisionApplications[0]!.outcome).toBe(
      "rejected_out_of_effective_window",
    );
  });

  it("P31: rule/dictionary change forces recomputation across candidate records in incremental run", () => {
    const row = makeRow(300, "训练家A", "2", {
      trainerType: "1",
      trainerTypeText: "物品",
      ruleText: "效果正文。|在自己的回合可以使用任意张物品卡。",
    });
    const scope = attestedFixture(BASE_SCOPE, [row]);
    const prev = runCardPipeline({ rawRows: [row], scope });
    const nextSnap = freezeSourceSnapshot([row], scope);
    const inc = planAndExecuteIncremental({
      previous: prev,
      nextSnapshot: nextSnap,
      decisions: DEFAULT_AUDITED_DECISIONS,
      rulesOrDictionaryChanged: true,
    });
    expect(inc.changes.fullRebuildReasons).toEqual(["rules_or_dictionary_changed"]);
    expect(inc.changes.recomputedPrintIds).toEqual([300]);
  });

  it("P32: incomplete commodity scope stops batch and never marks missing commodity prints as withdrawn", () => {
    const rA = makeRow(1, "卡A", "1", {}, { commodity_code: "SET_A" });
    const rB = makeRow(2, "卡B", "1", {}, { commodity_code: "SET_B" });
    const prev = runCardPipeline({
      rawRows: [rA, rB],
      scope: attestedFixture({ ...BASE_SCOPE, expectedCommodities: ["SET_A", "SET_B"] }, [rA, rB]),
    });
    const incompleteScope: SourceScopeDeclaration = {
      ...BASE_SCOPE,
      expectedCommodities: ["SET_A", "SET_B"],
    };
    const nextIncomplete = runCardPipeline({ rawRows: [rA], scope: incompleteScope });
    expect(nextIncomplete.batchIntegrity).toBe("invalid_stopped");
    expect(nextIncomplete.canHandoff).toBe(false);

    const inc = planAndExecuteIncremental({
      previous: prev,
      nextSnapshot: nextIncomplete.snapshot,
      decisions: DEFAULT_AUDITED_DECISIONS,
    });
    expect(inc.changes.withdrawnPrintIds).toEqual([]);
    expect(inc.changes.absentUnconfirmedPrintIds).toEqual([2]);
  });

  it("P33: reappeared print ID with changed name/category is re-verified and does not inherit old decisions", () => {
    const oldRow = insuranceRow();
    const original = runCardPipeline({
      rawRows: [oldRow],
      scope: attestedFixture(BASE_SCOPE, [oldRow]),
    });
    expect(original.archives[0]!.decisionApplications[0]!.outcome).toBe("applied");
    const withdrawnPrev = runCardPipeline({
      rawRows: [],
      scope: attestedFixture({ ...BASE_SCOPE, withdrawnPrintIds: [12402] }, []),
    });
    const removal = planAndExecuteIncremental({
      previous: original,
      nextSnapshot: withdrawnPrev.snapshot,
      decisions: DEFAULT_AUDITED_DECISIONS,
    });
    expect(removal.changes.withdrawnPrintIds).toEqual([12402]);
    const reusedIdNewCard = makeRow(12402, "全新宝可梦", "1");
    const nextSnap = freezeSourceSnapshot(
      [reusedIdNewCard],
      attestedFixture(BASE_SCOPE, [reusedIdNewCard]),
    );
    const inc = planAndExecuteIncremental({
      previous: withdrawnPrev,
      nextSnapshot: nextSnap,
      decisions: DEFAULT_AUDITED_DECISIONS,
      historicalWithdrawnIds: new Set(removal.changes.withdrawnPrintIds),
    });
    expect(inc.changes.reappearedPrintIds).toEqual([12402]);
    expect(inc.archives[0]!.rawName).toBe("全新宝可梦");
    expect(inc.archives[0]!.decisionApplications[0]!.outcome).toBe("rejected_identity_mismatch");
    expect(oldRow.id).toBe(12402);
  });

  it("P34: idempotent redelivery of same chunk deduplicates cleanly while conflicting payload fails", () => {
    const r1 = makeRow(10, "小火龙", "1", {}, { deliveryCredential: "cred-10" });
    const r1Dup = makeRow(10, "小火龙", "1", {}, { deliveryCredential: "cred-10" });
    const okRes = runCardPipeline({
      rawRows: [r1, r1Dup],
      scope: attestedFixture(BASE_SCOPE, [r1]),
      purpose: "formal",
      chunkSize: 1,
    });
    expect(okRes.canHandoff).toBe(true);
    expect(okRes.archives).toHaveLength(1);
    expect(okRes.snapshot.deduplicatedDeliveries).toEqual([10]);

    const r1Conflict = makeRow(10, "小火龙", "1", { hp: 999 }, { deliveryCredential: "cred-10" });
    const badRes = runCardPipeline({ rawRows: [r1, r1Conflict], scope: BASE_SCOPE });
    expect(badRes.batchIntegrity).toBe("invalid_stopped");
  });

  it("P35, P36, P37, P39, P40: AtomicHandoffStore enforces CAS concurrency, idempotent ack, snapshot reads, rollback with active match lock, and validation isolation", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dojo-recovery-"));
    onTestFinished(() => fs.rmSync(directory, { recursive: true, force: true }));
    const store = new AtomicHandoffStore(directory);
    const rowV1 = makeRow(1, "伊布", "1", { hp: 60 });
    const rowV2 = makeRow(1, "伊布", "1", { hp: 70 });
    const rowV2Alt = makeRow(1, "伊布", "1", { hp: 80 });

    const b1 = runCardPipeline({
      rawRows: [rowV1],
      scope: attestedFixture(BASE_SCOPE, [rowV1]),
      purpose: "formal",
    });
    const validationOnly = runCardPipeline({
      rawRows: [rowV2],
      scope: BASE_SCOPE,
      purpose: "validation_only",
    });

    // Confirm V1
    const c1 = store.confirmHandoff({
      handoffId: "h-1",
      result: b1,
      expectedPredecessorBatchId: null,
      confirmedAt: "2026-12-16T01:00:00Z",
    });
    expect(c1.status).toBe("confirmed");

    // P36: Idempotent ack retry
    const c1Retry = new AtomicHandoffStore(directory).confirmHandoff({
      handoffId: "h-1",
      result: b1,
      expectedPredecessorBatchId: null,
      confirmedAt: "2026-12-16T01:00:05Z",
    });
    expect(c1Retry.status).toBe("idempotent_replay");
    expect(store.getHistory()).toHaveLength(1);

    // P37: Reader opens handle on V1 before V2 commits
    const readerV1 = store.openReadHandle()!;
    // Active match locks V1 (P39)
    const lockedMatchBatch = store.lockMatchToCurrentBatch("match-001");
    expect(lockedMatchBatch).toBe(b1.manifest.batchId);

    const previous = store.loadBatch(b1.manifest.batchId);
    const b2 = runCardPipeline({
      rawRows: [rowV2],
      scope: attestedFixture(BASE_SCOPE, [rowV2]),
      purpose: "formal",
      previous,
    });
    const b2Stale = runCardPipeline({
      rawRows: [rowV2Alt],
      scope: attestedFixture(BASE_SCOPE, [rowV2Alt]),
      purpose: "formal",
      previous,
    });

    // Confirm V2
    const c2 = store.confirmHandoff({
      handoffId: "h-2",
      result: b2,
      expectedPredecessorBatchId: b1.manifest.batchId,
      confirmedAt: "2026-12-16T02:00:00Z",
    });
    expect(c2.status).toBe("confirmed");

    // P37: Reader still sees complete V1 snapshot (hp=60), new reader sees V2 (hp=70)
    expect(readerV1.archives[0]!.baseFacts.hp).toBe(60);
    expect(store.openReadHandle()!.archives[0]!.baseFacts.hp).toBe(70);

    // P35: Late stale plan built on V1 is rejected after V2 committed
    const staleAttempt = store.confirmHandoff({
      handoffId: "h-stale",
      result: b2Stale,
      expectedPredecessorBatchId: b1.manifest.batchId,
      confirmedAt: "2026-12-16T02:05:00Z",
    });
    expect(staleAttempt.status).toBe("rejected_stale_predecessor");

    // P40: Validation-only candidate & incomplete artifacts rejected
    const valAttempt = store.confirmHandoff({
      handoffId: "h-val",
      result: validationOnly,
      expectedPredecessorBatchId: b2.manifest.batchId,
      confirmedAt: "2026-12-16T02:10:00Z",
    });
    expect(valAttempt.status).toBe("rejected_validation_only");

    // P39: Rollback creates new auditable handoff record; active match keeps original immutable V1 lock
    const rb = store.rollbackToBatch({
      handoffId: "h-rb",
      targetBatchId: b1.manifest.batchId,
      expectedPredecessorBatchId: b2.manifest.batchId,
      review: {
        reviewer: "test",
        reason: "verified original input and restrictions",
        targetDigest: c1.record!.manifestSha256,
      },
      confirmedAt: "2026-12-16T03:00:00Z",
    });
    expect(rb.status).toBe("confirmed");
    expect(rb.record!.kind).toBe("rollback");
    expect(store.openReadHandle()!.archives[0]!.baseFacts.hp).toBe(60);
    expect(store.getMatchLockedBatch("match-001")!.batchId).toBe(b1.manifest.batchId);
  });

  it("P38: Full-vs-Incremental comparator detects a single dropped reverse-dependency edge even when counts match", () => {
    const r1 = makeRow(1, "皮卡丘", "1");
    const r2 = makeRow(2, "皮卡丘", "1");
    const full = runCardPipeline({ rawRows: [r1, r2], scope: BASE_SCOPE });
    const droppedEdges = [...full.reverseDependencies.slice(0, -1), full.reverseDependencies[0]!];
    expect(droppedEdges).toHaveLength(full.reverseDependencies.length);
    const report = compareFullAndIncremental(
      full.archives,
      full.reverseDependencies,
      full.archives,
      droppedEdges,
    );
    expect(report.equivalent).toBe(false);
    expect(report.differences.some((d) => d.includes("missing_reverse_dependency"))).toBe(true);
  });

  // === Spec 13 Appendix 6 §5: 9-Item Incremental Paper Rehearsal + Missing-Slice Fault ===

  it("Rehearsal (§5): upstream fixes 12402 subtype + new textless print matches independent full run identically", () => {
    const raw12402 = insuranceRow();
    const raw209 = makeRow(209, "伊布", "1", {
      abilityItemList: [
        { abilityName: "啃咬", abilityText: "none", abilityCost: "11", abilityDamage: "20" },
      ],
    });

    const batch1 = runCardPipeline({
      rawRows: [raw209, raw12402],
      scope: attestedFixture(BASE_SCOPE, [raw209, raw12402]),
    });
    expect(batch1.catalog.trainerReclassifiedPrints).toEqual([12402]);
    expect(batch1.catalog.trainerGluedPrefixPrints).toEqual([12402]);
    expect(batch1.catalog.trainerSubtypeCounts.pokemon_tool).toBe(1);

    // Batch 2: upstream fixes 12402 to trainerType=4 (keeping identical text) + adds new print 25000 of 伊布
    const fixed12402 = insuranceSubtype("4", "宝可梦道具");
    const newEevee = makeRow(25000, "伊布", "1", {
      abilityItemList: [
        { abilityName: "啃咬", abilityText: "none", abilityCost: "11", abilityDamage: "20" },
      ],
    });

    const fullBatch2 = runCardPipeline({
      rawRows: [raw209, fixed12402, newEevee],
      scope: attestedFixture(BASE_SCOPE, [raw209, fixed12402, newEevee]),
      predecessorBatchId: batch1.manifest.batchId,
    });
    const incRun = planAndExecuteIncremental({
      previous: batch1,
      nextSnapshot: fullBatch2.snapshot,
      decisions: DEFAULT_AUDITED_DECISIONS,
    });
    expect(incRun.changes.addedPrintIds).toEqual([25000]);
    expect(incRun.changes.affectedByReverseDepsPrintIds).toContain(209);
    expect(incRun.issues).toEqual(fullBatch2.issues);
    const eq = compareFullAndIncremental(
      fullBatch2.archives,
      fullBatch2.reverseDependencies,
      incRun.archives,
      incRun.reverseDependencies,
    );

    expect(eq.equivalent).toBe(true);
    expect(fullBatch2.catalog.totalPrints).toBe(3);
    expect(fullBatch2.catalog.totalRawNames).toBe(2); // 伊布 already existed
    expect(fullBatch2.catalog.byKind.D.slotRefs).toBe(2);
    expect(fullBatch2.catalog.trainerReclassifiedPrints).toEqual([]); // no longer needed!
    expect(fullBatch2.catalog.trainerGluedPrefixPrints).toEqual([12402]); // still glued!
    expect(fullBatch2.catalog.trainerSubtypeCounts.pokemon_tool).toBe(1); // NOT double-counted!
    expect(fullBatch2.archiveById.get(12402)!.decisionApplications[0]!.outcome).toBe(
      "not_needed_upstream_fixed",
    );
  });
});
