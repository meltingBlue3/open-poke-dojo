import {
  clone,
  lookup,
  ENERGY_ATTRIBUTE_BY_CODE,
  type CardDefinition,
  type CardDefinitionId,
  type GameplayCardId,
  type AbilitySlotId,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
  type EnergyAttributeCode,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
import { verificationContent } from "./verification.js";
// Local sample print IDs occupy the 30xxx range. This is a verification bundle.
export const stage3Content: MatchContentBundle = {
  ...clone(verificationContent),
  version: "verification-3b",
};
const identity = (id: number, name: string) => ({
  name,
  gameplayId: String(id) as GameplayCardId,
  definitionId: ("sample-" + id) as CardDefinitionId,
});
function register(printId: number, d: CardDefinition) {
  stage3Content.prints[printId] = { printId, gameplayId: d.gameplayId };
  stage3Content.definitions[d.gameplayId] = d;
}
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Trainer = Extract<CardDefinition, { category: "trainer" }>;
const body = (id: number, name: string, fields: Partial<Pokemon> = {}): Pokemon => ({
  ...identity(id, name),
  category: "pokemon",
  basic: true,
  stage: "basic",
  hp: 120,
  attribute: 11,
  weakness: null,
  resistance: null,
  retreat: 1,
  abilities: [],
  attacks: [],
  hasRuleBox: false,
  ...fields,
});
function mon(id: number, name: string, fields: Partial<Pokemon> = {}) {
  register(id, body(id, name, fields));
}
function trainer(
  id: number,
  name: string,
  subtype: Trainer["subtype"],
  fields: Partial<Trainer> = {},
) {
  register(id, {
    ...identity(id, name),
    category: "trainer",
    subtype,
    requires: "none",
    effect: [],
    ...fields,
  });
}
function slot(
  id: string,
  name: string,
  mechanic: AbilitySlotDefinition["mechanic"] & string,
  power = false,
): AbilitySlotDefinition {
  return { id: id as AbilitySlotId, name, mechanic, ...(power ? { powerKind: "vstar" } : {}) };
}
const move = (
  id: string,
  name: string,
  damage: number,
  fields: Partial<AttackSlotDefinition> = {},
): AttackSlotDefinition => ({ id, name, damage, cost: [11], ...fields });
for (const attribute of [2, 3, 4, 5, 6, 7, 8] as const)
  register(attribute, {
    ...identity(attribute, "基本" + ENERGY_ATTRIBUTE_BY_CODE[attribute] + "能量"),
    category: "energy",
    basic: true,
    provides: [attribute],
  });
function special(
  id: number,
  name: string,
  units: EnergyAttributeCode[][],
  text?: NonNullable<CardDefinition["energyProfile"]>["text"],
) {
  register(id, {
    ...identity(id, name),
    category: "energy",
    basic: false,
    energyProfile: { units, ...(text ? { text } : {}) },
  });
}
special(30001, "双重无色能量", [[11], [11]]);
special(30002, "彩虹能量样本", [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]);
special(9181, "双重涡轮能量", [[11], [11]], "turbo");
lookup(stage3Content, 9181).damageOut = -20;
special(14368, "喷射能量", [[11]], "jet");
special(12786, "逆转能量", [[11]], "reversal");
special(2542, "循环能量", [[11]], "recycle");
const flutter = lookup(stage3Content, 16275);
if (flutter.category === "pokemon") {
  flutter.abilities = [slot("F0010", "暗夜振翼", "suppress_active")];
  flutter.ruleTags = ["ancient"];
}
mon(30003, "钢翼样本", {
  attacks: [
    move("steel", "钢翼", 40, {
      a5Effect: [
        {
          kind: "modifier",
          side: "self",
          modifier: {
            kind: "damage_in",
            value: -30,
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
          },
        },
      ],
    }),
  ],
});
mon(30004, "等离子斩样本", {
  attacks: [
    move("plasma", "等离子斩", 50, {
      a5Effect: [
        {
          kind: "modifier",
          side: "self",
          modifier: {
            kind: "cannot_attack",
            value: 1,
            scope: "entity",
            duration: "until_end_of_next_turn_of",
          },
        },
      ],
    }),
  ],
});
mon(30005, "斩击进化样本", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "等离子斩样本",
  attacks: [move("cut", "斩击", 30)],
});
mon(16257, "铁荆棘ex", {
  hp: 230,
  attribute: 4,
  retreat: 4,
  weakness: { attribute: 6, factor: 2 },
  ruleTags: ["ex", "future"],
  hasRuleBox: true,
  prizes: 2,
  abilities: [slot("F0361", "初始化", "suppress_box")],
});
mon(30006, "多边兽");
mon(30007, "多边兽Ⅱ", { basic: false, stage: "stage1", evolvesFrom: "多边兽" });
mon(212, "多边兽乙型", {
  basic: false,
  stage: "stage2",
  evolvesFrom: "多边兽Ⅱ",
  skipFrom: "多边兽",
  hp: 130,
  abilities: [slot("F0615", "初始化", "devolve")],
});
trainer(30008, "神奇糖果", "item", { candy: true });
mon(30009, "洗翠黏美龙V", { hp: 220, ruleTags: ["V"], hasRuleBox: true, prizes: 2 });
mon(10234, "洗翠黏美龙VSTAR", {
  basic: false,
  stage: "vstar",
  evolvesFrom: "洗翠黏美龙V",
  hp: 270,
  attribute: 10,
  ruleTags: ["V", "VSTAR"],
  hasRuleBox: true,
  prizes: 2,
  abilities: [slot("V0020", "润泽星耀", "heal", true)],
  attacks: [move("v-attack", "VSTAR招式样本", 100, { powerKind: "vstar" })],
});
trainer(11000, "森林封印石", "pokemon_tool", {
  grant: slot("T0548", "星耀炼金术", "search", true),
});
for (const part of [1, 2, 3, 4] as const)
  mon(30010 + part, "合体样本V-UNION", {
    basic: false,
    stage: "vunion",
    vunionGroup: "union",
    vunionPart: part,
    prizes: 3,
    hp: 300,
    hasRuleBox: true,
    ruleTags: ["V", "V-UNION"],
  });
stage3Content.prints[30015] = {
  printId: 30015,
  gameplayId: lookup(stage3Content, 30011).gameplayId,
};
trainer(30016, "ACE SPEC物品样本", "item", {
  ruleTags: ["ace_spec"],
  effect: [{ kind: "draw_cards", count: 1 }],
});
special(30017, "ACE SPEC能量样本", [[11]]);
lookup(stage3Content, 30017).ruleTags = ["ace_spec"];
trainer(30018, "棱镜之星◇", "item", {
  ruleTags: ["prism_star"],
  effect: [{ kind: "draw_cards", count: 1 }],
});
trainer(18777, "零之大空洞", "stadium", { stadiumRule: "expand" });
trainer(11005, "崩塌的竞技场", "stadium", { stadiumRule: "shrink" });
trainer(9632, "神奥神殿", "stadium", { stadiumRule: "suppress_energy" });
mon(30019, "太晶样本ex", { ruleTags: ["tera", "ex"], prizes: 2, hasRuleBox: true });
mon(1688, "虫电宝", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "强颚鸡母虫",
  abilities: [{ id: "battery" as AbilitySlotId, name: "蓄电池" }],
  asAttachment: "special_energy",
  hostName: "锹农炮虫",
  energyProfile: { units: [[4], [4]] },
});
mon(30020, "锹农炮虫", { retreat: 2 });
mon(504, "脱壳忍者", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "土居忍士",
  abilities: [{ id: "vessel" as AbilitySlotId, name: "生命容器" }],
  asAttachment: "pokemon_tool",
  prizeDelta: -1,
});
for (const [id, name, hp] of [
  [13066, "古老的贝壳化石", 60],
  [14772, "卡比兽娃娃", 120],
] as const)
  trainer(id, name, "item", {
    asPokemon: body(id, name, {
      hp,
      prizes: id === 14772 ? 0 : 1,
      cannotRetreat: true,
      immuneConditions: true,
      abilities: id === 13066 ? [slot("F0974", "贝壳潮漩", "stadium_lock")] : [],
    }),
  });
trainer(30021, "大护符", "pokemon_tool", { hpBonus: 50 });
mon(30022, "扩容样本ex", {
  hasRuleBox: true,
  ruleTags: ["ex"],
  prizes: 2,
  abilities: [slot("F0390", "扩容", "expand_tools")],
});
trainer(30023, "额外回合样本", "item", { effect: [{ kind: "extra_turn" }] });
trainer(30024, "移除附着样本", "item", { effect: [{ kind: "detach", target: 0, index: 0 }] });
trainer(30025, "从弃牌区附着样本", "item", {
  effect: [{ kind: "attach_discard", target: 1, index: 0 }],
});

const ability = (
  id: string,
  rule: NonNullable<AbilitySlotDefinition["rule"]>,
  name: string,
): AbilitySlotDefinition => ({ id: id as AbilitySlotId, name, rule });
const free = (id: string, damage: number, fields: Partial<AttackSlotDefinition> = {}) =>
  move(id, id, damage, { cost: [], ...fields });
mon(31001, "祭典乐舞样本", {
  abilities: [ability("F0001", "festival", "祭典乐舞")],
  attacks: [free("dance", 60)],
});
mon(31002, "胜利之星样本", { abilities: [ability("F0807", "reroll", "胜利之星")] });
trainer(31003, "微寐森林", "stadium", { forest: true });
trainer(31004, "幸存锻炼器", "pokemon_tool", { survivalTool: true });
mon(31005, "振动拳样本", {
  attacks: [free("E4828", 10, { a5Effect: [{ kind: "trainer_lock" }] })],
});
trainer(31006, "娜姿的暗示", "supporter", { effect: [{ kind: "borrow", from: "rival_hand" }] });
mon(31007, "和声样本", { abilities: [ability("F0888", "harmony", "和声")] });
mon(31008, "伏特启动样本", { setup: "second", basic: false, stage: "stage1" });
mon(31009, "爆发力样本", { setup: "active", basic: false, stage: "stage1" });
mon(31010, "脱壳束缚样本", { setup: "ban" });
lookup(stage3Content, 14772).setup = "optional";
mon(31011, "安眠样本", { hp: 150, abilities: [ability("F0902", "sleep_heal", "安眠")] });
trainer(31012, "邓培", "supporter", {
  effect: [
    { kind: "draw_cards", count: 2 },
    { kind: "rps", reward: "draw" },
  ],
});
mon(31013, "天狗的替身样本", { abilities: [ability("F0650", "rewrite", "天狗的替身")] });
mon(31014, "毒囊样本", { abilities: [ability("F0470", "poison_sac", "毒囊")] });
trainer(31015, "大吾的决断", "supporter", {
  requires: "deck",
  effect: [
    { kind: "search_deck", max: 3 },
    { kind: "shuffle_deck" },
    { kind: "pause" },
    { kind: "end_requirement", match: "exempt" },
  ],
});
special(31016, "回力镖能量", [[11]]);
lookup(stage3Content, 31016).boomerang = true;
mon(31017, "基拉祈◇", { prizeEffect: "bonus", ruleTags: ["prism_star"] });
mon(31018, "吉利蛋", { prizeEffect: "coin" });
trainer(31019, "梦境球", "item", { prizeEffect: "dream" });
mon(31020, "瓦斯弹");
mon(31021, "伽勒尔双弹瓦斯", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "瓦斯弹",
  abilities: [ability("F0364", "gas", "化学变化气体")],
});
mon(31022, "结实样本", { hp: 230, abilities: [ability("sturdy", "survive", "结实")] });
mon(31023, "半梦半醒样本", { abilities: [ability("F0624", "nightmare", "半梦半醒")] });
mon(31024, "豁免样本", { abilities: [ability("F0253", "exempt", "豁免")] });
mon(31025, "水滴守护样本", { abilities: [ability("F0735", "rps_block", "水滴守护")] });
mon(31026, "连续攻击样本", {
  abilities: [ability("F0726", "repeat", "连续攻击")],
  attacks: [free("repeat", 20)],
});
mon(31027, "灼伤阻止样本", { abilities: [ability("F0562", "burn_lock", "灼伤阻止")] });
mon(31028, "双币样本", { abilities: [ability("F0377", "double_sleep", "双币")] });
mon(31029, "奇鲁莉安", { attribute: 5 });
mon(12713, "沙奈朵ex", {
  stage: "stage2",
  basic: false,
  evolvesFrom: "奇鲁莉安",
  hp: 310,
  attribute: 5,
  ruleTags: ["ex"],
  hasRuleBox: true,
  prizes: 2,
  abilities: [ability("F0058", "embrace", "精神拥抱")],
});
mon(31030, "招式时序样本", {
  hp: 230,
  attacks: [
    free("coin-pair", 0, { a5Effect: [{ kind: "coins", count: 2, designated: true }] }),
    free("coin-early", 0, {
      a5Effect: [{ kind: "coins", count: 2, designated: true, offerAfter: 1 }],
    }),
    free("E0113", 40, { preDamageSwitch: "self" }),
    free("E2046", 160, { preDamageSwitch: "opponent" }),
    free("E1686", 60, {
      preDamageSwitch: "self",
      a5Effect: [
        {
          kind: "random_branch",
          heads: [{ kind: "condition", side: "opponent", spec: { kind: "paralysis" } }],
          tails: [],
        },
      ],
    }),
    free("E0400", 120, { preDamageSwitch: "self", requiresSupporter: "xerosic" }),
    free("E1975", 60, { rpsDamage: true }),
    free("E3562", 90, { a5Effect: [{ kind: "rps", reward: "protect" }] }),
    free("E0083", 200, {
      cost: [2, 2, 11],
      a5Effect: [{ kind: "discard_energy" }, { kind: "pause" }],
    }),
    free("E1515", 0, { a5Effect: [{ kind: "borrow", from: "own_hand" }] }),
    free("E3963", 0, { a5Effect: [{ kind: "borrow", from: "rival_discard" }] }),
    free("E0766", 200, { cost: [6, 6, 11], powerKind: "gx", a5Effect: [{ kind: "gx_survival" }] }),
    free("E1291", 0, { a5Effect: [{ kind: "force_tails" }] }),
    free("E2818", 0, {
      a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion", counters: 6 } }],
    }),
    free("E2879", 0, {
      a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion", counters: 8 } }],
    }),
    free("E3907", 0, {
      a5Effect: [
        {
          kind: "condition",
          side: "opponent",
          spec: { kind: "sleep", coinsRequired: 2, headsRequired: 2 },
        },
      ],
    }),
    free("lethal", 230),
    free("early", 10, { firstTurn: true }),
    free("tails", 100, { failOnTails: true }),
    free("before", 100, { discardBefore: true }),
    free("after", 100, { a5Effect: [{ kind: "detach", target: 0, index: 0 }] }),
  ],
});
trainer(31031, "老大的指令", "supporter", {
  requires: "opponent_bench",
  effect: [{ kind: "switch_active", side: "opponent", target: "bench" }],
});
trainer(31032, "授招样本", "pokemon_tool", { grantedAttacks: [free("grant", 20)] });
trainer(31033, "灼伤场地", "stadium", { burnLock: true });
mon(31034, "基础压制样本", { abilities: [ability("F0182", "basic_lock", "基础压制")] });
mon(31035, "错配豁免样本", { abilities: [ability("F0216", "other_exempt", "错配豁免")] });
trainer(31036, "支援样本", "supporter", { effect: [{ kind: "draw_cards", count: 2 }] });

trainer(31037, "一树", "supporter", { effect: [{ kind: "designate" }] });
trainer(31038, "检定样本", "item", { effect: [{ kind: "coins", count: 2 }] });

mon(31039, "帝王拿波V", {
  ruleTags: ["V"],
  hasRuleBox: true,
  prizes: 2,
  abilities: [ability("opposing-basics", "opposing_basics", "压制基础")],
});

trainer(31040, "祭典会场", "stadium", { festivalGrounds: true });
trainer(31041, "库瑟洛斯奇的企图", "supporter", { supporterKey: "xerosic" });
