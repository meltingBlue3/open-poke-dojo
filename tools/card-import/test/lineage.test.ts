import { describe, it, expect } from "vitest";
import { cleanSinglePrint } from "../src/cleaning.js";
import { applyDecisionsToPrint, DEFAULT_AUDITED_DECISIONS } from "../src/decisions.js";
import { buildLineage } from "../src/lineage.js";
import type { FrozenRawRecord } from "../src/types.js";

const hit = { abilityName: "啃咬", abilityText: "NONE", abilityCost: "11", abilityDamage: "20" };
const env = {
  region: "CN",
  language: "zh-CN",
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  effectiveAt: "2026-12-16T00:00:00Z",
};
function fixture(patch: Record<string, unknown> = {}, id = 209, name = "伊布", type = "1") {
  const parsedDetail = {
    id,
    cardType: type,
    cardName: name,
    ...(type === "1"
      ? { evolveText: "基础", attribute: "11", hp: 60, retreatCost: 0, abilityItemList: [hit] }
      : {}),
    ...patch,
  };
  const rec: FrozenRawRecord = {
    printId: id,
    row: {
      id,
      name,
      card_type: type,
      yoren_code: null,
      commodity_code: null,
      image_url: null,
      cdn_image_url: null,
      list_json: "{}",
      detail_json: JSON.stringify(parsedDetail),
      updated_at: null,
      local_image_path: null,
    },
    parsedList: {},
    parsedDetail,
    listParseError: null,
    detailParseError: null,
    crossLocationIssues: [],
    unknownKeys: [],
  };
  const archive = applyDecisionsToPrint(rec, cleanSinglePrint(rec), [], env);
  return { rec, archive, view: buildLineage(rec, archive) };
}
describe("04 source lineage", () => {
  it("retains missing, empty, null, numeric zero and whole-field sentinels independently", () => {
    const a = fixture();
    const b = fixture({ skills: [], ruleText: " ", resistanceFormula: null });
    expect(a.view.fields["detail.skills"]).toEqual({ state: "missing_key" });
    expect(b.view.fields["detail.skills"]).toEqual({ state: "empty_array", length: 0 });
    expect(b.view.fields["detail.retreatCost"]).toMatchObject({ state: "explicit_zero", raw: 0 });
    expect(b.view.fields["detail.resistanceFormula"]).toEqual({ state: "explicit_null" });
    expect(b.view.fields["detail.ruleText"]).toMatchObject({
      state: "empty_or_whitespace",
      raw: " ",
    });
    expect(a.view.slots[0]).toMatchObject({
      sourceFieldPath: "detail.abilityItemList[1]",
      fields: { abilityText: { state: "sentinel", raw: "NONE" } },
    });
    expect(JSON.stringify(a.view)).not.toContain("detail_json");
  });
  it("maps NFKC expansions, formatting characters and two different line breaks to codepoints", () => {
    const raw = "𠀀㍍\u200c\\n\nＡ";
    const { view } = fixture({ cardFeatureItemList: [{ featureName: "none", featureDesc: raw }] });
    expect(view.slots[1]?.fields).toMatchObject({
      featureName: { state: "present" },
      featureDesc: {
        raw,
        span: { start: 0, end: 7 },
        loose: "𠀀メートル\\nA",
        edits: [
          [1, 2, "メートル"],
          [2, 3, ""],
          [5, 6, ""],
          [6, 7, "A"],
        ],
        breaks: [
          { start: 3, rawText: "\\n" },
          { start: 5, rawText: "\n" },
        ],
      },
    });
  });
  it("retains the disputed reward without turning it into a corrected prize count", () => {
    const ruleText = "当宝可梦VMAX【昏厥】时，对手将拿取2张奖赏卡。";
    const { view } = fixture({ ruleText, pokemonType: "1|2" }, 11161, "捷拉奥拉VMAX");
    expect(view.segments).toMatchObject([{ rawText: ruleText, role: "rule_box" }]);
    expect(view.ruleSignals).toMatchObject([
      { id: "R03", sourcePaths: ["detail.pokemonType", "detail.ruleText"] },
    ]);
    const reward = view.rewards[0]!;
    expect(Array.from(ruleText).slice(reward.span.start, reward.span.end).join("")).toBe(
      "拿取2张奖赏卡",
    );
    expect(view.findingKeys.some((k) => k.endsWith("vmax_reward_text_anomaly"))).toBe(true);
  });
  it("joins the original ordinal to one member and disconnects ambiguous identities", () => {
    const { rec, archive } = fixture({ abilityItemList: [null, hit] });
    const members = {
      "209:D:2": {
        memberId: "D0033",
        parentId: null,
        expectedId: "D0033",
        differences: [],
        rawDifferences: [],
        refs: [],
      },
    };
    expect(buildLineage(rec, archive, members).slots).toMatchObject([
      { memberId: "D0033", originalOrder: 2, sourceFieldPath: "detail.abilityItemList[2]" },
    ]);
    expect(
      buildLineage({ ...rec, crossLocationIssues: ["name conflict"] }, archive, members),
    ).toMatchObject({
      detached: true,
      slots: [],
      grants: [],
      corrections: [],
      adopted: null,
      ruleSignals: [],
    });
    expect(() => buildLineage(rec, { ...archive, printId: 210 })).toThrow(/identity mismatch/);
  });
  it("links the approved tool classification to its decision while preserving its original label", () => {
    const decision = DEFAULT_AUDITED_DECISIONS[0]!;
    const identity = decision.precondition.identities![12402]!;
    const { rec } = fixture(
      {
        trainerType: "1",
        trainerTypeText: "物品",
        ruleText: identity.ruleText,
        collectionNumber: identity.collectionNumber,
      },
      12402,
      "打空保险",
      "2",
    );
    const source = {
      ...rec,
      row: { ...rec.row, yoren_code: identity.yorenCode, commodity_code: identity.commodityCode },
    };
    const result = buildLineage(
      source,
      applyDecisionsToPrint(source, cleanSinglePrint(source), [decision], env),
    );
    expect(result.rawSubtype).toBe("item");
    expect(result.adoptedSubtype).toBe("pokemon_tool");
    expect(result.corrections).toMatchObject([
      {
        decisionId: decision.decisionId,
        revision: 1,
        fieldPath: "detail.trainerType",
        adoptedValue: "pokemon_tool",
        outcome: "applied",
      },
    ]);
    expect(result.segments.map((s) => s.rawText).join("")).toBe(identity.ruleText);
  });
  it("points at a grant inside the single trainer slot without counting another action", () => {
    const ruleText =
      "身上放有这张卡牌的「宝可梦V」，可以使用这个【VSTAR】力量。\n\n●●●\u3000星耀重力\n在对手的所有「宝可梦V」身上放置伤害指示物，直到其剩余HP均变为「100」点为止。[对战中，己方的【VSTAR】力量只能使用1次。]";
    const { view } = fixture(
      { ruleText, trainerType: "4", trainerTypeText: "宝可梦道具" },
      10427,
      "大地封印石",
      "2",
    );
    expect(view.slots).toHaveLength(1);
    expect(view.grants[0]?.sourceSlotKey).toBe(view.slots[0]?.slotKey);
    const span = view.grants[0]!.symbols!;
    expect(Array.from(ruleText).slice(span.start, span.end).join("")).toBe("●●●");
  });
});
