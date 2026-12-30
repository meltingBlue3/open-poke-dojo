import { registerTimedAttacks } from "./stage3-timed-attacks.js";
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
const identity = (id: string, name: string) => ({
  name,
  gameplayId: id.slice(3) as GameplayCardId,
  definitionId: ("sample-" + id.slice(3)) as CardDefinitionId,
});
function register(printId: string, d: CardDefinition) {
  stage3Content.prints[printId] = { printId, gameplayId: d.gameplayId };
  stage3Content.definitions[d.gameplayId] = d;
}
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Trainer = Extract<CardDefinition, { category: "trainer" }>;
const body = (id: string, name: string, fields: Partial<Pokemon> = {}): Pokemon => ({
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
function mon(id: string, name: string, fields: Partial<Pokemon> = {}) {
  register(id, body(id, name, fields));
}
function trainer(
  id: string,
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
  mechanic: AbilitySlotDefinition["script"] & string,
  power = false,
): AbilitySlotDefinition {
  return {
    id: id as AbilitySlotId,
    name,
    script: mechanic,
    ...(power ? { powerKind: "vstar" } : {}),
  };
}
const move = (
  id: string,
  name: string,
  damage: number,
  fields: Partial<AttackSlotDefinition> = {},
): AttackSlotDefinition => ({ id, name, damage, cost: [11], ...fields });
for (const attribute of [2, 3, 4, 5, 6, 7, 8] as const)
  register("cn:" + attribute, {
    ...identity("cn:" + attribute, "基本" + ENERGY_ATTRIBUTE_BY_CODE[attribute] + "能量"),
    category: "energy",
    basic: true,
    provides: [attribute],
  });
function special(id: string, name: string, units: EnergyAttributeCode[][], script?: string) {
  register(id, {
    ...identity(id, name),
    category: "energy",
    basic: false,
    energyProfile: { units },
    ...(script ? { script: "energy." + script } : {}),
  });
}
special("cn:30001", "双重无色能量", [[11], [11]]);
special("cn:30002", "彩虹能量样本", [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]);
special("cn:9181", "双重涡轮能量", [[11], [11]]);
lookup(stage3Content, "cn:9181").damageOut = -20;
special("cn:14368", "喷射能量", [[11]], "jet");
special("cn:12786", "逆转能量", [[11]], "reversal");
special("cn:2542", "循环能量", [[11]], "recycle");
const flutter = lookup(stage3Content, "cn:16275");
if (flutter.category === "pokemon") {
  flutter.abilities = [slot("F0010", "暗夜振翼", "suppress_active")];
  flutter.ruleTags = ["ancient"];
}
mon("cn:30003", "钢翼样本", {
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
mon("cn:30004", "等离子斩样本", {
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
mon("cn:30005", "斩击进化样本", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "等离子斩样本",
  attacks: [move("cut", "斩击", 30)],
});
mon("cn:16257", "铁荆棘ex", {
  hp: 230,
  attribute: 4,
  retreat: 4,
  weakness: { attribute: 6, factor: 2 },
  ruleTags: ["ex", "future"],
  hasRuleBox: true,
  prizes: 2,
  abilities: [slot("F0361", "初始化", "suppress_box")],
});
mon("cn:30006", "多边兽");
mon("cn:30007", "多边兽Ⅱ", { basic: false, stage: "stage1", evolvesFrom: "多边兽" });
mon("cn:212", "多边兽乙型", {
  basic: false,
  stage: "stage2",
  evolvesFrom: "多边兽Ⅱ",
  skipFrom: "多边兽",
  hp: 130,
  abilities: [slot("F0615", "初始化", "devolve")],
});
trainer("cn:30008", "神奇糖果", "item", { candy: true });
mon("cn:30009", "洗翠黏美龙V", { hp: 220, ruleTags: ["V"], hasRuleBox: true, prizes: 2 });
mon("cn:10234", "洗翠黏美龙VSTAR", {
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
trainer("cn:11000", "森林封印石", "pokemon_tool", {
  grant: slot("T0548", "星耀炼金术", "search", true),
});
for (const part of [1, 2, 3, 4] as const)
  mon("cn:" + (30010 + part), "合体样本V-UNION", {
    basic: false,
    stage: "vunion",
    vunionGroup: "union",
    vunionPart: part,
    prizes: 3,
    hp: 300,
    hasRuleBox: true,
    ruleTags: ["V", "V-UNION"],
  });
stage3Content.prints["cn:30015"] = {
  printId: "cn:30015",
  gameplayId: lookup(stage3Content, "cn:30011").gameplayId,
};
trainer("cn:30016", "ACE SPEC物品样本", "item", {
  ruleTags: ["ace_spec"],
  effect: [{ kind: "draw_cards", count: 1 }],
});
special("cn:30017", "ACE SPEC能量样本", [[11]]);
lookup(stage3Content, "cn:30017").ruleTags = ["ace_spec"];
trainer("cn:30018", "棱镜之星◇", "item", {
  ruleTags: ["prism_star"],
  effect: [{ kind: "draw_cards", count: 1 }],
});
trainer("cn:18777", "零之大空洞", "stadium", {
  staticModifiers: [
    {
      kind: "bench_limit",
      scope: "both_boards",
      limit: 8,
      requiresOwnBoardMatch: { kind: "hasTrait", value: "tera" },
    },
  ],
});
trainer("cn:11005", "崩塌的竞技场", "stadium", {
  staticModifiers: [{ kind: "bench_limit", scope: "both_boards", limit: 4 }],
});
trainer("cn:9632", "神奥神殿", "stadium", { stadiumRule: "suppress_energy" });
mon("cn:30019", "太晶样本ex", { ruleTags: ["tera", "ex"], prizes: 2, hasRuleBox: true });
mon("cn:1688", "虫电宝", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "强颚鸡母虫",
  abilities: [{ id: "battery" as AbilitySlotId, name: "蓄电池" }],
  asAttachment: "special_energy",
  hostName: "锹农炮虫",
  energyProfile: { units: [[4], [4]] },
});
mon("cn:30020", "锹农炮虫", { retreat: 2 });
mon("cn:504", "脱壳忍者", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "土居忍士",
  abilities: [{ id: "vessel" as AbilitySlotId, name: "生命容器" }],
  asAttachment: "pokemon_tool",
  prizeDelta: -1,
});
for (const [id, name, hp] of [
  ["cn:13066", "古老的贝壳化石", 60],
  ["cn:14772", "卡比兽娃娃", 120],
] as const)
  trainer(id, name, "item", {
    asPokemon: body(id, name, {
      hp,
      prizes: id === "cn:14772" ? 0 : 1,
      cannotRetreat: true,
      immuneConditions: true,
      abilities: id === "cn:13066" ? [slot("F0974", "贝壳潮漩", "stadium_lock")] : [],
    }),
  });
trainer("cn:30021", "大护符", "pokemon_tool", { hpBonus: 50 });
mon("cn:30022", "扩容样本ex", {
  hasRuleBox: true,
  ruleTags: ["ex"],
  prizes: 2,
  abilities: [
    {
      id: "F0390" as AbilitySlotId,
      name: "扩容",
      staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 4 }],
    },
  ],
});
trainer("cn:30023", "额外回合样本", "item", {
  effect: [{ kind: "behavior", id: "verify.extra_turn" }],
});
trainer("cn:30024", "移除附着样本", "item", {
  effect: [{ kind: "behavior", id: "verify.detach", params: { target: 0, index: 0 } }],
});
trainer("cn:30025", "从弃牌区附着样本", "item", {
  effect: [{ kind: "behavior", id: "verify.attach_discard", params: { target: 1, index: 0 } }],
});

const ability = (
  id: string,
  rule: NonNullable<AbilitySlotDefinition["script"]>,
  name: string,
): AbilitySlotDefinition => ({ id: id as AbilitySlotId, name, script: rule });
const free = (id: string, damage: number, fields: Partial<AttackSlotDefinition> = {}) =>
  move(id, id, damage, { cost: [], ...fields });
mon("cn:31001", "祭典乐舞样本", {
  abilities: [ability("F0001", "festival", "祭典乐舞")],
  attacks: [free("dance", 60)],
});
mon("cn:31002", "胜利之星样本", { abilities: [ability("F0807", "reroll", "胜利之星")] });
trainer("cn:31003", "微寐森林", "stadium", { script: "stadium.forest" });
trainer("cn:31004", "幸存锻炼器", "pokemon_tool", { script: "tool.survive" });
mon("cn:31005", "振动拳样本", {
  attacks: [free("E4828", 10, { a5Effect: [{ kind: "behavior", id: "verify.trainer_lock" }] })],
});
trainer("cn:31006", "娜姿的暗示", "supporter", {
  effect: [{ kind: "behavior", id: "verify.borrow", params: { from: "rival_hand" } }],
});
mon("cn:31007", "和声样本", { abilities: [ability("F0888", "harmony", "和声")] });
mon("cn:31008", "伏特启动样本", { setup: "second", basic: false, stage: "stage1" });
mon("cn:31009", "爆发力样本", { setup: "active", basic: false, stage: "stage1" });
mon("cn:31010", "脱壳束缚样本", { setup: "ban" });
lookup(stage3Content, "cn:14772").setup = "optional";
mon("cn:31011", "安眠样本", { hp: 150, abilities: [ability("F0902", "sleep_heal", "安眠")] });
trainer("cn:31012", "邓培", "supporter", {
  effect: [
    { kind: "draw_cards", count: 2 },
    { kind: "behavior", id: "verify.rps", params: { reward: "draw" } },
  ],
});
mon("cn:31013", "天狗的替身样本", { abilities: [ability("F0650", "rewrite", "天狗的替身")] });
mon("cn:31014", "毒囊样本", { abilities: [ability("F0470", "poison_sac", "毒囊")] });
trainer("cn:31015", "大吾的决断", "supporter", {
  requires: "deck",
  effect: [
    { kind: "search_deck", max: 3 },
    { kind: "shuffle_deck" },
    { kind: "behavior", id: "verify.pause" },
    { kind: "behavior", id: "verify.end_requirement", params: { match: "exempt" } },
  ],
});
special("cn:31016", "回力镖能量", [[11]]);
lookup(stage3Content, "cn:31016").script = "energy.boomerang";
mon("cn:31017", "基拉祈◇", { prizeEffect: "bonus", ruleTags: ["prism_star"] });
mon("cn:31018", "吉利蛋", { prizeEffect: "coin" });
trainer("cn:31019", "梦境球", "item", { prizeEffect: "dream" });
mon("cn:31020", "瓦斯弹");
mon("cn:31021", "伽勒尔双弹瓦斯", {
  basic: false,
  stage: "stage1",
  evolvesFrom: "瓦斯弹",
  abilities: [ability("F0364", "gas", "化学变化气体")],
});
mon("cn:31022", "结实样本", { hp: 230, abilities: [ability("sturdy", "survive", "结实")] });
mon("cn:31023", "半梦半醒样本", { abilities: [ability("F0624", "nightmare", "半梦半醒")] });
mon("cn:31024", "豁免样本", { abilities: [ability("F0253", "exempt", "豁免")] });
mon("cn:31025", "水滴守护样本", { abilities: [ability("F0735", "rps_block", "水滴守护")] });
mon("cn:31026", "连续攻击样本", {
  abilities: [ability("F0726", "repeat", "连续攻击")],
  attacks: [free("repeat", 20)],
});
mon("cn:31027", "灼伤阻止样本", { abilities: [ability("F0562", "burn_lock", "灼伤阻止")] });
mon("cn:31028", "双币样本", { abilities: [ability("F0377", "double_sleep", "双币")] });
mon("cn:31029", "奇鲁莉安", { attribute: 5 });
mon("cn:12713", "沙奈朵ex", {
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
registerTimedAttacks(mon, free);
trainer("cn:31031", "老大的指令", "supporter", {
  requires: "opponent_bench",
  effect: [{ kind: "switch_active", side: "opponent", target: "bench" }],
});
trainer("cn:31032", "授招样本", "pokemon_tool", { grantedAttacks: [free("grant", 20)] });
trainer("cn:31033", "灼伤场地", "stadium", { script: "stadium.burn" });
mon("cn:31034", "基础压制样本", { abilities: [ability("F0182", "basic_lock", "基础压制")] });
mon("cn:31035", "错配豁免样本", { abilities: [ability("F0216", "other_exempt", "错配豁免")] });
trainer("cn:31036", "支援样本", "supporter", { effect: [{ kind: "draw_cards", count: 2 }] });

trainer("cn:31037", "一树", "supporter", {
  effect: [{ kind: "behavior", id: "verify.designate" }],
});
trainer("cn:31038", "检定样本", "item", { effect: [{ kind: "coins", count: 2 }] });

mon("cn:31039", "帝王拿波V", {
  ruleTags: ["V"],
  hasRuleBox: true,
  prizes: 2,
  abilities: [ability("opposing-basics", "opposing_basics", "压制基础")],
});

trainer("cn:31040", "祭典会场", "stadium", { script: "stadium.festival" });
trainer("cn:31041", "库瑟洛斯奇的企图", "supporter", { supporterKey: "xerosic" });
