import { expect, test } from "vitest";
import {
  matchPassiveTemplate,
  matchDamageHealingTemplate,
} from "./card-batch-passive-templates.mjs";

const cases = [
  ["这只宝可梦，不受到对手宝可梦所使用招式的效果影响。", { script: "std.cover-protection" }],
  [
    "只要这只宝可梦在场上，自己所有的宝可梦，受到对手宝可梦的招式的伤害「-10」。",
    {
      staticModifiers: [
        { kind: "damage_in", scope: "own_board", delta: -10, opponentAttackOnly: true },
      ],
    },
  ],
  [
    "这只宝可梦，不受到对手「宝可梦【ex】・【V】」的招式的伤害。",
    { script: "std.block-ex-v-damage" },
  ],
  [
    "当这只宝可梦，在战斗场上受到对手宝可梦的招式的伤害时，会令使用了招式的宝可梦陷入【灼伤】状态。",
    { script: "std.retaliate-burn" },
  ],
  [
    "当这只宝可梦在战斗场上受到对手宝可梦的招式的伤害时，令使用了招式的宝可梦陷入【中毒】状态。",
    { script: "std.retaliate-poison" },
  ],
  [
    "当这只宝可梦的HP为全满的状态下，这只宝可梦受到招式的伤害而【昏厥】时，这只宝可梦不会【昏厥】，而是以剩余HP为「10」的状态留在场上。",
    { script: "survive" },
  ],
];

test.each(cases)("passive complete clause %s", (text, fields) => {
  expect(matchPassiveTemplate(text)?.fields).toEqual(fields);
  expect(matchPassiveTemplate(text.replaceAll("，", ","))?.fields).toEqual(fields);
  expect(matchPassiveTemplate(text + "然后，从自己牌库上方抽取1张卡牌。")).toBeNull();
  expect(matchPassiveTemplate("仅在自己的回合，" + text)).toBeNull();
});
test.each([
  "只要这只宝可梦在备战区，自己所有的宝可梦，受到对手宝可梦的招式的伤害「-10」。",
  "只要这只宝可梦在场上，自己所有的宝可梦，受到对手宝可梦的招式的伤害「-15」。",
  "这只宝可梦，不受到对手「宝可梦【ex】」的招式的伤害。",
  "当这只宝可梦，在战斗场上受到对手宝可梦的招式的伤害时，会令使用了招式的宝可梦陷入【麻痹】状态。",
  "当这只宝可梦，在备战区受到对手宝可梦的招式的伤害时，会令使用了招式的宝可梦陷入【中毒】状态。",
  "当这只宝可梦的HP为全满的状态下，这只宝可梦受到招式的伤害而【昏厥】时，这只宝可梦不会【昏厥】，而是以剩余HP为「20」的状态留在场上。",
])("reject a narrower/different ability %s", (text) => {
  expect(matchPassiveTemplate(text)).toBeNull();
});

test("actual damage healing requires complete wording and a flat nonzero damage column", () => {
  const t = "回复这只宝可梦与给对手战斗宝可梦造成的伤害相同数值的HP。";
  expect(matchDamageHealingTemplate(t, "30")).toEqual({
    tag: "heal_actual_damage",
    fields: { damage: 30, a5Effect: [{ kind: "behavior", id: "std.heal-actual-active-damage" }] },
  });
  for (const raw of ["30+", "30×", "30-", "none", "0"])
    expect(matchDamageHealingTemplate(t, raw)).toBeNull();
  expect(matchDamageHealingTemplate(t + "然后，重洗牌库。", "30")).toBeNull();
  expect(matchDamageHealingTemplate(t.replace("战斗", "备战"), "30")).toBeNull();
});
