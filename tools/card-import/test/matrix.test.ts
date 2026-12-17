import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { cleanSinglePrint } from "../src/cleaning.js";
import { applyDecisionsToPrint } from "../src/decisions.js";
import { crossCheckAgainstMatrix09 } from "../src/matrix.js";
import { freezeSourceSnapshot } from "../src/snapshot.js";

const matrixPath = path.resolve(
  import.meta.dirname,
  "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
);
// Minimal extracts of the frozen source, keeping original punctuation and separators.
const samples = [
  {
    id: 209,
    name: "伊布",
    card_type: "1",
    detail: {
      abilityItemList: [
        { abilityName: "啃咬", abilityText: "none", abilityCost: "11", abilityDamage: "20" },
      ],
      regulationMarkText: "B",
    },
  },
  {
    id: 881,
    name: "高级球",
    card_type: "2",
    detail: {
      ruleText:
        "这张卡牌，只有将自己的2张手牌放于弃牌区后才可使用。\n\n将自己牌库中的1张宝可梦，在给对手看过之后，加入手牌。并重洗牌库。|在自己的回合可以使用任意张物品卡。",
      regulationMarkText: "A",
      trainerType: "1",
    },
  },
  {
    id: 1163,
    name: "西狮海壬",
    card_type: "1",
    detail: {
      abilityItemList: [
        {
          abilityName: "催眠飞溅",
          abilityText: "使对手的战斗宝可梦陷入【睡眠】状态。",
          abilityCost: "3,11,11",
          abilityDamage: "80",
        },
      ],
      cardFeatureItemList: [
        {
          featureName: "和声",
          featureDesc:
            "只要这只宝可梦在场上，当从手牌将能量附着于自己的宝可梦身上时，可以同时最多附着2张。（因招式、「和声」以外的特性、训练家而附着能量的情况除外。）",
        },
      ],
      regulationMarkText: "B",
    },
  },
  {
    id: 1716,
    name: "玛夏多&怪力GX",
    card_type: "1",
    detail: {
      abilityItemList: [
        {
          abilityName: "报复",
          abilityText:
            "在上一个对手的回合，如果因为招式的伤害，而导致自己的宝可梦【昏厥】的话，则追加造成90点伤害。",
          abilityCost: "6,11",
          abilityDamage: "30+",
        },
        {
          abilityName: "百裂冲击",
          abilityText: "none",
          abilityCost: "6,6,11",
          abilityDamage: "160",
        },
        {
          abilityName: "绝顶雄风GX",
          abilityText:
            "如果追加附有1个能量的话，则在下一个对手的回合，这只宝可梦受到招式的伤害而【昏厥】时，这只宝可梦不会【昏厥】，而会以剩余「10」点HP的状态留在场上。[对战中，己方的GX招式只能使用1次。]",
          abilityCost: "6,6,11,12",
          abilityDamage: "200",
        },
      ],
      ruleText: "当TAG TEAM【昏厥】时，对手将拿取3张奖赏卡。",
      regulationMarkText: "C",
    },
  },
  {
    id: 8184,
    name: "打空保险",
    card_type: "2",
    detail: {
      ruleText:
        "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。|当身上放有这张卡牌的宝可梦使用招式时，因招式的伤害或效果自己抛掷硬币而出现反面的话，则在自己的回合结束时，从自己的牌库上方抽取3张卡牌。|在自己的回合可以使用任意张物品卡。",
      regulationMarkText: "E",
      trainerType: "4",
    },
  },
  {
    id: 10948,
    name: "阿罗拉 六尾VSTAR",
    card_type: "1",
    detail: {
      abilityItemList: [
        {
          abilityName: "冰雪幻象",
          abilityText:
            "这个招式的伤害，不计算对手的战斗宝可梦身上所附加的效果。在下一个对手的回合，这只宝可梦不会受到拥有特性的宝可梦的招式的伤害。",
          abilityCost: "3,11,11",
          abilityDamage: "160",
        },
      ],
      skills: [
        {
          related: "vstar",
          type: "ability",
          name: "银雪星耀",
          desc: "造成对手场上「宝可梦V」的数量×70点伤害。这个招式的伤害不计算弱点、抗性。[对战中，己方的VSTAR力量只能使用1次。]",
          damage: "70×",
        },
      ],
      ruleText: "当宝可梦VSTAR【昏厥】时，对手将拿取2张奖赏卡。",
      regulationMarkText: "F",
    },
  },
  {
    id: 11954,
    name: "夜光能量",
    card_type: "3",
    detail: {
      ruleText:
        "只要这张卡牌，被附着于宝可梦身上，就被视作1个所有属性的能量。\n\n如果身上附着了这张卡牌宝可梦，身上附着了除这张卡牌以外的特殊能量的话，则这张卡牌被视作1个【无】能量。",
      regulationMarkText: "G",
      energyType: "2",
    },
  },
];
const scope = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "subset_draft" as const,
  completeCredential: true,
  effectiveAt: "2026-12-16T00:00:00Z",
};

function archives(inputs: typeof samples) {
  const rows = inputs.map(({ detail, ...row }) => ({
    ...row,
    detail_json: JSON.stringify({
      ...detail,
      id: row.id,
      cardName: row.name,
      cardType: row.card_type,
      yorenCode: String(row.id),
      commodityCode: "S",
    }),
    list_json: JSON.stringify({
      id: row.id,
      name: row.name,
      cardType: row.card_type,
      yorenCode: String(row.id),
      commodityCode: "S",
    }),
    yoren_code: String(row.id),
    commodity_code: "S",
    image_url: null,
    cdn_image_url: null,
    updated_at: null,
    local_image_path: null,
  }));
  return freezeSourceSnapshot(rows, scope).records.map((rec) =>
    applyDecisionsToPrint(rec, cleanSinglePrint(rec), [], scope),
  );
}

it("maps the actual variants, separate abilities and candidate evidence even in a partial run", () => {
  const result = crossCheckAgainstMatrix09(archives(samples), matrixPath);
  expect(result.trustedBaseline).toBe(true);
  expect(result.matchedPrints).toBe(false);
  expect(result.multiTextAffectedPrintsIfParentApplied).toBe(3);
  expect(result.slotMembers["1163:E:1"]?.refs).toContain("L07");
  expect(result.slotMembers["1163:F:1"]?.refs).toEqual(
    expect.arrayContaining(["G07", "X07", "Y07"]),
  );
  expect(result.slotsByMember["T0570"]).toEqual(["8184:T:1"]);
  expect(result.slotsByMember["D0033"]).toEqual(["209:D:1"]);
  expect(result.slotsByMember["V0038"]).toEqual(["10948:V:1"]);
  expect(result.slotMembers["8184:T:1"]?.memberId).toBe("T0570.2");
  expect(result.slotMembers["881:T:1"]?.memberId).toBe("T0297.2");
  expect(result.slotMembers["11954:N:1"]?.memberId).toBe("N0003.2");
});

it("rejects same-size substitutions, reorder and display text, reports new prints separately", () => {
  const changed = structuredClone(samples);
  const get = (id: number) => changed.find((r) => r.id === id)!.detail;
  changed.push({ ...structuredClone(changed.find((r) => r.id === 209)!), id: 25000 });
  get(209).abilityItemList![0]!.abilityDamage = "999";
  get(1716).abilityItemList!.reverse();
  get(10948).skills![0]!.type = "feature";
  get(881).ruleText = get(881).ruleText!.replace(
    "将自己牌库中的1张宝可梦",
    "选择自己牌库中的1张宝可梦",
  );
  get(8184).ruleText = get(8184).ruleText!.replace("。|当", "。当");
  get(11954).ruleText = get(11954)
    .ruleText!.replace("这张卡牌宝可梦", "这张卡牌的宝可梦")
    .replace("身上附着了除", "身上还附着了除");
  const result = crossCheckAgainstMatrix09(archives(changed), matrixPath);
  expect(result.addedPrints).toEqual([25000]);
  expect(result.matchedMembers).toBe(false);
  expect(result.multiTextAffectedPrintsIfParentApplied).toBe(0);
  for (const key of [
    "209:D:1",
    "1716:E:1",
    "1716:E:3",
    "10948:V:1",
    "881:T:1",
    "8184:T:1",
    "11954:N:1",
    "25000:D:1",
  ]) {
    expect(result.slotMembers[key]?.memberId, key).toBeNull();
    expect(result.slotMembers[key]?.refs).toEqual([]);
  }
  expect(result.slotMembers["1716:E:1"]?.differences.join()).toContain("reorder");
  expect(result.slotMembers["209:D:1"]?.differences.join()).toContain("damage");
  expect(result.slotMembers["10948:V:1"]?.differences.join()).toContain("powerForm");
  expect(result.slotsByMember["D0033"]).toBeUndefined();
});

it("detects an untrusted 09 copy even when only review metadata changed", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "matrix09-"));
  try {
    const other = path.join(dir, "matrix.json");
    writeFileSync(other, readFileSync(matrixPath, "utf8").replace("本地资料快照", "未知来源"));
    const result = crossCheckAgainstMatrix09(archives(samples), other);
    expect(result.trustedBaseline).toBe(false);
    expect(result.baselineMismatches).toHaveLength(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
