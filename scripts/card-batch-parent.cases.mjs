import { expect, test } from "vitest";
import { parentAttackTemplate } from "./card-batch-parent-templates.mjs";

test.each([
  ["在下一个自己的回合，这只宝可梦无法使用「斩落」。", "80", "斩落", "lock_own_executed_slot"],
  [
    "抛掷1次硬币如果为正面，则选择自己牌库中最多2张「基本【水】能量」，附着于这只宝可梦身上。并重洗牌库。",
    "none",
    "引潮",
    "coin_attach_self_water",
  ],
  [
    "选择自己牌库中的1张竞技场，在给对手看过之后加入手牌。并重洗牌库。",
    "none",
    "领地构筑",
    "stadium_search",
  ],
  ["抛掷2次硬币，如果全为正面的话，则追加造成20伤害。", "10+", "跳跃高手", "two_heads_bonus"],
])("parent exact clause %s", (t, raw, name, tag) => {
  expect(parentAttackTemplate(t, raw, name)?.tag).toBe(tag);
  expect(parentAttackTemplate(t + "然后，抽取1张卡牌。", raw, name)).toBeNull();
  expect(parentAttackTemplate(t, "10-", name)).toBeNull();
});
test("slot restriction is bound to its own attack; different named attack is not recognized", () => {
  const t = "在下一个自己的回合，这只宝可梦无法使用「斩落」。";
  expect(parentAttackTemplate(t, "80", "劈开")).toBeNull();
  expect(parentAttackTemplate(t, "80")).toBeNull();
});
test.each([
  ["在下一个对手的回合，将对手抛掷的硬币的结果，全部视作反面。", "none"],
  ["选择对手反面朝上的1张奖赏卡，查看那张卡牌的正面后放回原处。", "none"],
  ["抛掷2次硬币，如果有1次为正面，则追加造成20伤害。", "10+"],
  ["选择自己牌库中的1张竞技场，在给对手看过之后加入手牌。", "none"],
  [
    "抛掷1次硬币如果为正面，则选择自己牌库中最多2张「基本【火】能量」，附着于这只宝可梦身上。并重洗牌库。",
    "none",
  ],
])("other mechanics must not accidentally pass parent template %s", (t, raw) => {
  expect(parentAttackTemplate(t, raw, "试招")).toBeNull();
});
