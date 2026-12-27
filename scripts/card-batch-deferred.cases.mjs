import { expect, test } from "vitest";
import { attackTemplate, abilityTemplate } from "./card-batch-templates.mjs";
// Preserve real counterexamples: no partial-card fallback, including from future authoring changes.
const attacks = [
  [
    19193,
    {
      abilityName: "能量环",
      abilityText: "选择这只宝可梦身上附着的1个能量，放回手牌。",
      abilityCost: "1",
      abilityDamage: "50",
    },
  ],
  [
    11237,
    {
      abilityName: "泼洒凝胶",
      abilityText:
        "在下一个对手的回合，受到这个招式影响的宝可梦在使用招式时，对手将抛掷1次硬币。如果为反面则那个招式失败。",
      abilityCost: "3,11",
      abilityDamage: "20",
    },
  ],
  [
    15656,
    {
      abilityName: "喷射冲撞",
      abilityText: "给自己的1只备战宝可梦，也造成20伤害。[备战宝可梦不计算弱点、抗性。]",
      abilityCost: "6,6",
      abilityDamage: "60",
    },
  ],
  [
    13249,
    {
      abilityName: "能量车轮",
      abilityText: "选择这只宝可梦身上附着的2个【恶】能量，转附于1只备战宝可梦身上。",
      abilityCost: "7,7",
      abilityDamage: "70",
    },
  ],
  [
    19954,
    {
      abilityName: "喷射旋风",
      abilityText: "选择这只宝可梦身上附着的3个能量，转附于1只备战宝可梦身上。",
      abilityCost: "1,1,1,11",
      abilityDamage: "210",
    },
  ],
  [
    11417,
    {
      abilityName: "胡思乱想",
      abilityText: "在下一个对手的回合，将对手抛掷的硬币的结果，全部视作反面。",
      abilityCost: "11",
      abilityDamage: "none",
    },
  ],
  [
    19962,
    {
      abilityName: "搜索之眼",
      abilityText: "选择对手反面朝上的1张奖赏卡，查看那张卡牌的正面后放回原处。",
      abilityCost: "11",
      abilityDamage: "none",
    },
  ],
  [
    15983,
    {
      abilityName: "磁力充能",
      abilityText: "选择自己弃牌区中最多2张「基本【4】能量」，附着于1只备战宝可梦身上。",
      abilityCost: "11",
      abilityDamage: "none",
    },
  ],
  [
    13170,
    {
      abilityName: "恐慌花纹",
      abilityText:
        "抛掷硬币直到出现反面，在不看正面的前提下，选择与出现正面次数相同数量的对手的手牌，放于弃牌区。",
      abilityCost: "11",
      abilityDamage: "none",
    },
  ],
  [
    16222,
    {
      abilityName: "啃咬丢弃",
      abilityText:
        "抛掷3次硬币，在不看正面的前提下，选择与出现正面次数相同数量的对手的手牌，放于弃牌区。",
      abilityCost: "11,11",
      abilityDamage: "50",
    },
  ],
];
const features = [
  [
    15612,
    {
      featureName: "高热反应堆",
      featureDesc:
        "在自己的回合，当这只宝可梦从备战区被放入战斗场时，可使用1次。选择任意数量的自己场上宝可梦身上附着的【火】能量，转附于这只宝可梦身上。",
    },
  ],
  [
    12665,
    {
      featureName: "适应进化",
      featureDesc: "这只宝可梦，即使是最初的自己的回合，以及刚被放出的回合也可进行进化。",
    },
  ],
  [
    23138,
    {
      featureName: "湿气",
      featureDesc: "只要这只宝可梦在场上，就将双方所有宝可梦的令自身【昏厥】的效果的特性全部消除。",
    },
  ],
  [
    17427,
    {
      featureName: "祭典乐舞",
      featureDesc:
        "如果场上有「祭典会场」的话，则这只宝可梦，可以连续使用2次拥有的招式。（如果第1次的招式令对手的战斗宝可梦【昏厥】的话，则在下一只对手的宝可梦被放于战斗场后，继续使用第2次招式。）",
    },
  ],
  [
    11431,
    {
      featureName: "毅力",
      featureDesc:
        "当这只宝可梦，受到招式的伤害而【昏厥】时，自己抛掷1次硬币。如果为正面，则这只宝可梦不会【昏厥】，而是以剩余HP为「10」的状态留在场上。",
    },
  ],
  [
    18730,
    {
      featureName: "变隐高手",
      featureDesc:
        "当这只宝可梦受到招式的伤害时，自己抛掷1次硬币。如果为正面，则这只宝可梦不受到该伤害。",
    },
  ],
];
test.each(attacks)("deferred real print %i has no complete attack template", (_, attack) => {
  expect(attackTemplate(attack)).toBeNull();
});
test.each(features)("deferred real print %i has no complete ability template", (_, ability) => {
  expect(abilityTemplate(ability)).toBeNull();
});
