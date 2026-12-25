import { type RawCardRow } from "@open-poke-dojo/card-import";
import { raw } from "./confirmed-fixture.js";

// Fabricated base facts and raw JSON, with exact slot identities from the
// committed 09 matrix. These are test receipts, not complete physical cards.
type Template =
  | { id: "L07"; revision: 1; condition: "poison" | "burn" | "sleep" | "confusion" }
  | { id: "L14"; revision: 1; count: number }
  | { id: "L21"; revision: 1; side: "self" | "opponent"; count: number };
type Slot = {
  memberId: string;
  text: string;
  name: string;
  cost: string;
  damage: string;
  template?: Template;
};
type Sample = { id: number; name: string; mark: string; slots: Slot[] };
const sleep = "使对手的战斗宝可梦陷入【睡眠】状态。";
const draw = (n: number, own = "自己的") => "从" + own + "牌库上方抽取" + n + "张卡牌。";
const condition = (kind: string) => "使对手的战斗宝可梦陷入【" + kind + "】状态。";

function slot(
  memberId: string,
  name: string,
  text: string,
  cost: string,
  damage: string,
  template?: Template,
): Slot {
  return { memberId, name, text, cost, damage, ...(template ? { template } : {}) };
}

const L07 = (condition: "poison" | "burn" | "sleep" | "confusion"): Template => ({
  id: "L07",
  revision: 1,
  condition,
});
const L14 = (count: number): Template => ({ id: "L14", revision: 1, count });
const L21 = (side: "self" | "opponent", count: number): Template => ({
  id: "L21",
  revision: 1,
  side,
  count,
});

export const accepted: Sample[] = [
  {
    id: 102,
    name: "小火龙",
    mark: "B",
    slots: [slot("E1168", "火焰牙", condition("灼伤"), "2,11", "20", L07("burn"))],
  },
  {
    id: 432,
    name: "走路草",
    mark: "A",
    slots: [slot("E1122", "毒粉", condition("中毒"), "1", "none", L07("poison"))],
  },
  {
    id: 765,
    name: "呆呆兽",
    mark: "B",
    slots: [slot("E0411", "哈欠", sleep, "11", "none", L07("sleep"))],
  },
  {
    id: 1190,
    name: "溶食兽",
    mark: "B",
    slots: [
      slot("E0411", "哈欠", sleep, "11", "none", L07("sleep")),
      slot("E4919", "毒液", condition("中毒"), "5", "none", L07("poison")),
    ],
  },
  {
    id: 1298,
    name: "晃晃斑",
    mark: "A",
    slots: [slot("E4874", "晃晃重拳", condition("混乱"), "11", "30", L07("confusion"))],
  },
  {
    id: 7687,
    name: "钥圈儿",
    mark: "E",
    slots: [slot("E0260", "解锁", draw(2), "11", "10", L14(2))],
  },
  {
    id: 10122,
    name: "伊布",
    mark: "D",
    slots: [
      slot("E4892", "最初的一步", draw(1, "自己"), "11", "none", L14(1)),
      slot("D0879", "摆尾拍击", "none", "11,11,11", "30"),
    ],
  },
  {
    id: 4265,
    name: "独角犀牛",
    mark: "D",
    slots: [
      slot(
        "E5259",
        "踏平",
        "将对手牌库上方的2张卡牌放于弃牌区。",
        "6,11",
        "none",
        L21("opponent", 2),
      ),
      slot("D0489", "大地粉碎", "none", "6,6,11", "70"),
    ],
  },
  {
    id: 12729,
    name: "地鼠",
    mark: "G",
    slots: [
      slot("E1899", "开洞头击", "将自己牌库上方1张卡牌放于弃牌区。", "6", "30", L21("self", 1)),
    ],
  },
  {
    id: 4326,
    name: "老翁龙",
    mark: "D",
    slots: [
      slot("E5387", "龙之波动", "将自己牌库上方2张卡牌放于弃牌区。", "11,11", "80", L21("self", 2)),
    ],
  },
];

export const unsafe: Sample[] = [
  {
    id: 475,
    name: "皮卡丘",
    mark: "A",
    slots: [
      slot("D0055", "摆尾拍击", "none", "11", "10"),
      slot(
        "E0342",
        "电击",
        "抛掷1次硬币如果为正面，则使对手的战斗宝可梦陷入【麻痹】状态。",
        "4,11",
        "20",
      ),
    ],
  },
  {
    id: 1303,
    name: "多丽米亚",
    mark: "B",
    slots: [
      slot(
        "E3581",
        "报恩",
        "若希望，可从牌库上方抽取卡牌，直到自己的手牌数量为5张为止。",
        "11",
        "20",
      ),
    ],
  },
  {
    id: 2808,
    name: "钻角犀兽",
    mark: "C",
    slots: [
      slot(
        "E4179",
        "肮脏差事",
        "将对手牌库上方的1张卡牌放于弃牌区。在这个回合，如果从手牌使出了「坂木的放逐」的话，则额外将对手牌库上方的4张卡牌放于弃牌区。",
        "11,11",
        "none",
      ),
      slot("D0362", "角撞", "none", "6,11,11,11", "90"),
    ],
  },
  {
    id: 2838,
    name: "喵喵",
    mark: "C",
    slots: [
      slot("E3961", "猫日和", draw(2) + "然后，使这只宝可梦陷入【睡眠】状态。", "11", "none"),
      slot("D0347", "摆尾拍击", "none", "11,11", "30"),
    ],
  },
  {
    id: 10043,
    name: "藏饱栗鼠",
    mark: "F",
    slots: [
      slot("E0015", "招来", draw(2), "11", "none", L14(2)),
      slot(
        "E0567",
        "倾倒一空",
        "将自己的手牌全部放于弃牌区，如果将5张以上（包含5张）卡牌放于弃牌区的话，则追加造成150点伤害。",
        "11,11",
        "60+",
      ),
    ],
  },
];

export function rawRow(s: Sample): RawCardRow {
  return raw(s.id, s.name, "1", {
    evolveText: "基础",
    hp: 100,
    attribute: "11",
    retreatCost: 1,
    weaknessType: "6",
    weaknessFormula: "×2",
    regulationMarkText: s.mark,
    abilityItemList: s.slots.map((a) => ({
      abilityName: a.name,
      abilityCost: a.cost,
      abilityDamage: a.damage,
      abilityText: a.text,
    })),
  });
}

export const assignment = (s: Sample) => ({
  printId: s.id,
  gameplayId: "test.effect." + s.id,
  definitionId: "test.effect." + s.id + ".v1",
  attacks: s.slots.map((slot, index) => ({
    sourceSlot: [s.id, slot.memberId[0], index + 1].join(":"),
    id: "test.attack." + (index + 1),
  })),
});

export function attackParameters(s: Sample) {
  return s.slots.map((slot, i) => ({
    sourceSlot: assignment(s).attacks[i]!.sourceSlot,
    cost: slot.cost.split(",").map(Number),
    damage: slot.damage === "none" ? 0 : Number(slot.damage),
    ...(slot.template ? { template: slot.template } : {}),
  }));
}
