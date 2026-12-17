import { describe, expect, it } from "vitest";
import { cleanSinglePrint, detectRuleSignals, parseLiteralDamage } from "../src/cleaning.js";
import { classifyAndSegmentTrainer } from "../src/trainer.js";
import type { FrozenRawRecord } from "../src/types.js";

const hit = { abilityName: "啃咬", abilityText: "none", abilityDamage: "20", abilityCost: "11" };
const eevee = {
  hp: 60,
  retreatCost: 1,
  attribute: "11",
  evolveText: "基础",
  abilityItemList: [hit],
};
const item = "在自己的回合可以使用任意张物品卡。";
const legacy =
  "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。";
const grant = "身上放有这张卡牌的「宝可梦V」，可以使用这个【VSTAR】力量。";
const limit = "[对战中，己方的【VSTAR】力量只能使用1次。]";
const tool = {
  trainerType: "4",
  trainerTypeText: "宝可梦道具",
  ruleText:
    legacy +
    "|" +
    grant +
    " \n\n[特性] 星耀炼金术\n在自己的回合可以使用。选择自己牌库中任意1张卡牌，加入手牌。并重洗牌库。" +
    limit +
    "|" +
    item,
};

function record(
  parsedDetail: Record<string, unknown>,
  cardType = "1",
  name = "伊布",
): FrozenRawRecord {
  return {
    printId: 209,
    row: {
      id: 209,
      name,
      card_type: cardType,
      yoren_code: null,
      commodity_code: null,
      image_url: null,
      cdn_image_url: null,
      updated_at: null,
      local_image_path: null,
      list_json: "{}",
      detail_json: JSON.stringify(parsedDetail),
    },
    parsedList: {},
    parsedDetail,
    listParseError: null,
    detailParseError: null,
    unknownKeys: [],
    crossLocationIssues: [],
  };
}
describe("Trainer boundaries and grants", () => {
  it("separates 10888 even without a pipe and keeps the named stadium restriction", () => {
    const body = "双方所有「可达鸭」的【撤退】所需能量，各减少1个。";
    const standard =
      "在自己的回合，可以将1张竞技场卡放于战斗场旁。如果有别的竞技场卡被放于场上的话，则将此卡放于弃牌区。无法将同名的竞技场卡放于场上。";
    const t = classifyAndSegmentTrainer(body + "\n\n" + standard, "3", "竞技场");
    expect(t.matchedBoilerplateIds).toEqual(["stadium_v2"]);
    expect(t.proprietaryText).toBe(body);
    expect(t.segments.at(-1)?.rawText).toBe(standard);
    expect(
      classifyAndSegmentTrainer(body + standard.replace("放于弃牌区", "放入弃牌区"), "3", "竞技场")
        .hasStandardSentence,
    ).toBe(false);
  });
  it("maps supplementary and compatibility characters back to raw codepoints", () => {
    const body = "𠀀㍍正文";
    const raw = body + "|" + item;
    const t = classifyAndSegmentTrainer(raw, "1", "物品");
    expect(t.segments.at(-1)?.span).toEqual({ start: 5, end: Array.from(raw).length });
    expect(t.segments.map((s) => s.rawText).join("")).toBe(raw);
  });
  it.each(["引用说明：", "引用「前文", "（未闭合", "文字为：|"])(
    "protects possible quoted text %s",
    (prefix) => {
      const t = classifyAndSegmentTrainer(prefix + item, "1", "物品");
      expect(t.conflicts.length).toBeGreaterThan(0);
      expect(t.proprietaryText).toBe(prefix + item);
    },
  );
  it("keeps the tail quote of 21287 and accepts mixed-width paired brackets", () => {
    const t = classifyAndSegmentTrainer('并重洗牌库。"', "1", "物品");
    expect(t.conflicts).toContain("unclosed_delimiter@6");
    expect(t.adoptedSubtype).toBe("item");
    expect(
      classifyAndSegmentTrainer("(不包含这张卡牌）|" + item, "1", "物品").matchedBoilerplateIds,
    ).toEqual(["item_usage"]);
  });
  it.each([
    [tool.ruleText, "vstar_feature", "星耀炼金术", null, "vstar"],
    [
      legacy +
        "|" +
        grant +
        " \n\n●●●\u3000星耀重力\n在对手的所有「宝可梦V」身上放置伤害指示物，直到其剩余HP均变为「100」点为止。" +
        limit +
        "|" +
        item,
      "vstar_attack",
      "星耀重力",
      "●●●",
      "vstar",
    ],
    [
      legacy +
        "|身上放有这张卡牌的，拥有招式「撞击」的宝可梦，可以使用这张卡牌上的GX招式。[需要满足使用招式所需能量。]\n\n●●●●\u3000冲刺攻击GX\u3000200+\n抛掷硬币直到出现反面，追加造成正面次数×40点伤害。[对战中，己方的GX招式只能使用1次。]|" +
        item,
      "gx_attack",
      "冲刺攻击GX",
      "●●●●",
      "gx",
    ],
    [
      "身上放有这张卡牌的宝可梦，可以使用这张卡牌上的招式。[需要满足使用招式所需能量。]|【草】【水】【超 】萤石|将这只宝可梦身上附着的所有能量放于弃牌区。",
      "attack",
      "萤石",
      "【草】【水】【超 】",
      null,
    ],
  ] as const)(
    "anchors grant evidence in the raw string %s",
    (ruleText, powerKind, name, symbols, sharedLimit) => {
      const result = cleanSinglePrint(record({ ...tool, ruleText }, "2"));
      expect(result.rawSlots.map((s) => s.kind)).toEqual(["T"]);
      const g = result.grantedPowers[0]!;
      expect(g).toMatchObject({ powerKind, sharedLimit, name: { rawText: name } });
      expect(g.symbols?.rawText ?? null).toBe(symbols);
      expect(g.effect?.rawText).toBeTruthy();
      for (const part of [
        g.host,
        g.authorization,
        g.title,
        g.name,
        g.symbols,
        g.damage,
        g.requirements,
        g.effect,
        g.limit,
      ]) {
        if (part)
          expect(Array.from(ruleText).slice(part.span.start, part.span.end).join("")).toBe(
            part.rawText,
          );
      }
    },
  );
  it("keeps T0511.2 separate when the heading is missing", () => {
    const ruleText =
      "身上放有这张卡牌的宝可梦，可以使用这张卡牌上的招式。[需要满足使用招式所需能量。]\n放于宝可梦身上的这张卡牌，将在自己的回合结束时被放于弃牌区。|选择自己最多2只备战宝可梦，从自己牌库中选择从该宝可梦进化而来的卡牌各1张，各放于其身上进行进化。并重洗牌库。";
    const result = cleanSinglePrint(record({ ...tool, ruleText }, "2"));
    expect(result.grantedPowers[0]).toMatchObject({
      name: null,
      symbols: null,
      powerKind: "attack",
    });
    expect(result.findings).toContainEqual(
      expect.objectContaining({ code: "incomplete_grant", severity: "blocking_print" }),
    );
  });
  it("excludes references and incompatible source identities", () => {
    const ruleText = "可以使用进化前的招式。提及【VSTAR】力量。";
    expect(cleanSinglePrint(record({ ...tool, ruleText }, "2")).grantedPowers).toEqual([]);
    expect(
      cleanSinglePrint({ ...record(tool, "2"), crossLocationIssues: ["name mismatch"] }),
    ).toMatchObject({
      rawSlots: [],
      grantedPowers: [],
      ruleSignals: [],
      findings: [{ code: "cross_location_mismatch" }],
    });
  });
});
describe("Malformed fields are quarantined", () => {
  it("retains all-none placeholders as non-actions, never as ordinary attacks", () => {
    const placeholder = { abilityName: "none", abilityText: "none", abilityDamage: "none" };
    const r = cleanSinglePrint(record({ ...eevee, abilityItemList: [placeholder, hit] }));
    expect(r.rawSlots[0]).toMatchObject({
      kind: "D",
      textlessSubtype: "placeholder",
      disposition: "non_action",
      rawName: "none",
    });
    expect(r.rawSlots[1]?.disposition).toBeUndefined();
    expect(r.findings[0]?.code).toBe("attack_placeholder_slot");
  });
  it.each([
    { hp: undefined },
    { hp: 1.25 },
    { hp: -10 },
    { attribute: 11 },
    { evolveText: undefined },
    { retreatCost: -1 },
    { pokemonType: "1||2" },
    { specialCard: "7,7" },
    { abilityItemList: {} },
    { abilityItemList: [null] },
    { abilityItemList: [{ ...hit, extraCost: "12" }] },
    { abilityItemList: [{ ...hit, abilityCost: "" }] },
    { abilityItemList: [{ ...hit, abilityDamage: "9007199254740993" }] },
    { cardFeatureItemList: [{ featureName: "化石" }] },
    { resistanceType: "6", resistanceFormula: "" },
  ])("blocks %o", (bad) => {
    const result = cleanSinglePrint(record({ ...eevee, ...bad }));
    expect(result.findings.some((f) => f.severity === "blocking_print")).toBe(true);
  });
  it("retains the original position after a bad entry and refuses unsafe damage", () => {
    const r = cleanSinglePrint(record({ ...eevee, abilityItemList: [null, hit] }));
    expect(r.rawSlots[0]?.originalOrder).toBe(2);
    expect(r.findings[0]?.fieldPath).toBe("detail.abilityItemList[1]");
    expect(parseLiteralDamage({ n: "9007199254740993+" }, "n").baseValue).toBeNull();
  });
  it("distinguishes blank resistance, explicit zero and missing retreat", () => {
    const r = cleanSinglePrint(record({ ...eevee, resistanceFormula: "", retreatCost: 0 }));
    expect(r.baseFacts).toMatchObject({
      resistancePairStatus: "empty_string_formula",
      retreatMissingness: "explicit_zero",
    });
    expect(r.findings).toEqual([]);
  });
  it("checks malformed native attacks and missing native members", () => {
    const v = {
      related: "vstar",
      type: "ability",
      name: "星耀",
      desc: "正文",
      cost: "11",
      damage: "70×",
    };
    for (const skill of [
      null,
      { ...v, cost: "1," },
      { ...v, damage: "a" },
      { ...v, related: "unknown" },
    ]) {
      const r = cleanSinglePrint(record({ ...eevee, pokemonType: "1|3", skills: [skill] }));
      expect(r.findings.some((f) => f.severity === "blocking_print")).toBe(true);
      if (!skill)
        expect(r.findings.some((f) => f.code === "vstar_missing_native_power")).toBe(true);
    }
  });
  it("never upgrades special energy by its name or treats absent rules as a complete effect", () => {
    const special = { energyType: "2", energyTypeText: "特殊能量" };
    const result = cleanSinglePrint(record(special, "3", "基本草能量"));
    expect(result.baseFacts.attributeCode).toBeNull();
    expect(result.findings.map((f) => f.code)).toEqual([
      "energy_classification_conflict",
      "special_energy_missing_body",
    ]);
  });
  it("counts only the card's own knockout sentence", () => {
    const ruleText = "当宝可梦VSTAR【昏厥】时，对手将拿取2张奖赏卡。";
    expect(
      detectRuleSignals("伊布", "pokemon", { ruleText: "写着「" + ruleText + "」的卡牌。" }),
    ).toEqual([]);
    expect(detectRuleSignals("伊布", "trainer", { ruleText })).toEqual([]);
    expect(detectRuleSignals("黏美龙VSTAR", "pokemon", { ruleText })[0]?.id).toBe("R04");
  });
});
