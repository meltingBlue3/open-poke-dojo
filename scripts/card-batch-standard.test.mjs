import "./card-batch-deferred.cases.mjs";
import "./card-batch-parent.cases.mjs";
import "./card-batch-board.cases.mjs";
import "./card-batch-damage-templates.cases.mjs";
import "./card-batch-passive.cases.mjs";
import "./card-batch-zone.cases.mjs";
import "./card-batch-turn.cases.mjs";
import { expect, test } from "vitest";
import { packageBodySchema } from "../packages/cards/dist/index.js";
import { findScriptResolutionErrors } from "../packages/engine/dist/index.js";
import { DEFAULT_RULE_SCRIPTS } from "../packages/rules/dist/index.js";
import { abilityTemplate, attackTemplate, classify } from "./card-batch-templates.mjs";
import { parseRow, sameDefinition, signature } from "./card-batch-facts.mjs";
import { rows, projection } from "./card-batch-io.mjs";
const schema = packageBodySchema.pick({ revisions: true });
const atk = (abilityText, abilityDamage = "20") => ({
  abilityCost: "11",
  abilityName: "试招",
  abilityText,
  abilityDamage,
});
const def = {
  category: "pokemon",
  name: "示例",
  gameplayId: "demo",
  definitionId: "demo.v1",
  basic: true,
  stage: "basic",
  hp: 80,
  attribute: 11,
  retreat: 1,
  weakness: null,
  resistance: null,
  attacks: [{ id: "D1", name: "试招", cost: [11], damage: 20 }],
  abilities: [],
};
function check(definition) {
  schema.parse({ revisions: [{ definition }] });
  expect(
    findScriptResolutionErrors(
      { definitions: { demo: definition } },
      undefined,
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toEqual([]);
}
const heads = "抛掷1次硬币如果为正面，则";
const prevent = "在下一个对手的回合，这只宝可梦不受到招式的伤害";
const next = "在下一个对手的回合，受到这个招式影响的宝可梦";
const foe = "选择对手的1只备战宝可梦，将其与战斗宝可梦互换。";
const cases = [
  [
    "coin_transfer",
    "10",
    heads + "选择对手战斗宝可梦身上附着的1个能量，转附于对手的备战宝可梦身上。",
    { a5Effect: [{ heads: [{ id: "std.transfer-opponent-active" }], tails: [] }] },
  ],
  [
    "transfer_active",
    "30",
    "若希望，可选择对手战斗宝可梦身上附着的1个能量，转附于对手的备战宝可梦身上。",
    { a5Effect: [{ kind: "optional", nodes: [{ id: "std.transfer-opponent-active" }] }] },
  ],
  [
    "transfer_board",
    "none",
    "选择对手场上的宝可梦身上附着的1个能量，转附于对手的其他宝可梦身上。",
    { a5Effect: [{ id: "std.transfer-opponent-board" }] },
  ],
  ["inspect_hand", "none", "查看对手的手牌。", { a5Effect: [{ id: "std.inspect-opposing-hand" }] }],
  [
    "rocket_energy",
    "60+",
    "如果这只宝可梦身上附着了「火箭队能量」的话，则追加造成60伤害。",
    { script: "std.rocket-energy-bonus" },
  ],
  [
    "bench_named_basics",
    "none",
    "选择自己牌库中最多2张【基础】宝可梦的「大吾的宝可梦」，放于备战区。并重洗牌库。",
    {
      a5Effect: [
        { filter: "bench_basic", max: 2, predicate: { kind: "namePrefix", value: "大吾的" } },
        { kind: "shuffle_deck" },
      ],
    },
  ],
  [
    "search",
    "none",
    "选择自己牌库中的1张物品，在给对手看过之后加入手牌。并重洗牌库。",
    { a5Effect: [{ filter: "item", reveal: true, max: 1 }, { kind: "shuffle_deck" }] },
  ],
  ["coin_failure", "40", "抛掷1次硬币如果为反面，则这个招式失败。", { coin: "fail_on_tails" }],
  ["coin_bonus", "10+", heads + "追加造成20伤害。", { coin: { count: 1, per: 20 } }],
  [
    "coin_until_tails",
    "60×",
    "抛掷硬币直到出现反面，造成正面次数×60伤害。",
    { damage: 0, coin: { per: 60, count: "until_tails" } },
  ],
  [
    "coin_status",
    "10",
    heads + "令对手的战斗宝可梦陷入【麻痹】状态。",
    { a5Effect: [{ heads: [{ side: "opponent", spec: { kind: "paralysis" } }], tails: [] }] },
  ],
  [
    "coin_discard",
    "30",
    heads + "选择对手战斗宝可梦身上附着的1个能量，放于弃牌区。",
    { a5Effect: [{ heads: [{ target: "opponent_active", count: 1 }] }] },
  ],
  [
    "coin_prevent_damage",
    "none",
    heads + prevent + "。",
    { a5Effect: [{ heads: [{ modifier: { kind: "prevent_attack_damage" } }] }] },
  ],
  [
    "coin_protect",
    "20",
    heads + prevent + "和效果影响。",
    { a5Effect: [{ heads: [{ id: "std.protect-next-attack-turn" }] }] },
  ],
  [
    "cannot_attack",
    "20",
    "在下一个自己的回合，这只宝可梦无法使用招式。",
    { a5Effect: [{ side: "self", modifier: { duration: "until_end_of_next_turn_of" } }] },
  ],
  [
    "cannot_attack",
    "50",
    next + "，无法使用招式。",
    { a5Effect: [{ side: "opponent", modifier: { duration: "until_end_of_opponent_next_turn" } }] },
  ],
  [
    "cannot_retreat",
    "50",
    next + "，无法撤退。",
    { a5Effect: [{ modifier: { kind: "cannot_retreat" } }] },
  ],
  [
    "reduce_in",
    "50",
    "在下一个对手的回合，这只宝可梦所受到的招式的伤害「-20」。",
    { a5Effect: [{ modifier: { value: -20, kind: "damage_in" } }] },
  ],
  [
    "reduce_out",
    "none",
    next + "所使用的招式的伤害「-20」。",
    { a5Effect: [{ modifier: { value: -20, kind: "damage_out" } }] },
  ],
  ["switch_active", "50", "将这只宝可梦与备战宝可梦互换。", { a5Effect: [{ side: "self" }] }],
  [
    "switch_active",
    "50",
    "将对手的战斗宝可梦与备战宝可梦互换。[放于战斗场的宝可梦由对手选择。]",
    { a5Effect: [{ side: "opponent", chooser: "opponent", target: "active" }] },
  ],
  ["switch_active", "none", foe, { a5Effect: [{ side: "opponent", target: "bench" }] }],
  [
    "switch_then_hit",
    "none",
    foe + "然后，给新出场的宝可梦造成40伤害。",
    { preDamageSwitch: "self", damage: 40 },
  ],
  [
    "board_target",
    "none",
    "给对手的1只宝可梦，造成50伤害。[备战宝可梦不计算弱点、抗性。]",
    { targets: { zone: "any_opponent" }, damage: 50 },
  ],
  [
    "bench_extra",
    "30",
    "给对手的1只备战宝可梦，也造成30伤害。[备战宝可梦不计算弱点、抗性。]",
    { targets: { count: 1, benchDamage: 30 } },
  ],
  [
    "discard_units",
    "110",
    "选择这只宝可梦身上附着的2个能量，放于弃牌区。",
    { a5Effect: [{ target: "active", count: 2 }] },
  ],
  [
    "discard_attached_energy",
    "60",
    "选择对手战斗宝可梦身上附着的1个能量，放于弃牌区。",
    { a5Effect: [{ target: "opponent_active", count: 1 }] },
  ],
  [
    "discard_attached_energy",
    "60",
    "将这只宝可梦身上附着的能量全部放于弃牌区。",
    { a5Effect: [{ count: "all", target: "active" }] },
  ],
  [
    "heal_user",
    "none",
    "回复这只宝可梦「30」HP。",
    { a5Effect: [{ target: "source", amount: 30 }] },
  ],
  [
    "self_condition",
    "130",
    "令这只宝可梦陷入【混乱】状态。",
    { a5Effect: [{ side: "self", spec: { kind: "confusion" } }] },
  ],
  [
    "bench_basic",
    "none",
    "选择自己牌库中最多3张【基础】宝可梦，放于备战区。并重洗牌库。",
    { a5Effect: [{ filter: "bench_basic", max: 3 }, { kind: "shuffle_deck" }] },
  ],
  [
    "mill",
    "230",
    "将自己牌库上方4张卡牌放于弃牌区。",
    { a5Effect: [{ id: "resource.discard_top", params: { count: 4 } }] },
  ],
  [
    "mill",
    "none",
    "将对手牌库上方2张卡牌放于弃牌区。",
    { a5Effect: [{ id: "rules.discard-opponent-top", params: { count: 2 } }] },
  ],
  ["ignore_resistance", "20", "这个招式的伤害不计算抗性。", { ignore: { resistance: true } }],
  [
    "defender_trait",
    "100+",
    "如果对手的战斗宝可梦是「宝可梦【ex】・V」的话，则追加造成100伤害。",
    { damageExpr: { cond: { predicate: { kind: "any" } }, then: { value: 100 } } },
  ],
  [
    "defender_counters",
    "30+",
    "追加造成对手战斗宝可梦身上放置的伤害指示物数量×10伤害。",
    { script: "std.defender-counters-10" },
  ],
  [
    "add_count",
    "10+",
    "追加造成对手战斗宝可梦身上附着的能量数量×50伤害。",
    {
      damageExpr: { factor: 50, expr: { kind: "attached_energy_units", scope: "opponent_active" } },
    },
  ],
];
test.each(cases)("%s accounts for the complete %s clause %s", (tag, raw, text, fields) => {
  const t = attackTemplate(atk(text, raw));
  expect(t).toMatchObject({ tag, fields });
  check({ ...def, attacks: [{ ...def.attacks[0], ...t.fields }] });
  expect(attackTemplate(atk(text + "从自己的牌库上方抽取1张卡牌。", raw))).toBeNull();
  expect(attackTemplate(atk(text, "50-"))).toBeNull();
});
test.each([
  [
    "这只宝可梦所受到的招式的伤害「-30」。",
    { staticModifiers: [{ kind: "damage_in", scope: "self", delta: -30 }] },
  ],
  [
    "当这只宝可梦，在战斗场上受到对手宝可梦的招式的伤害时，将3个伤害指示物放置于使用了招式的宝可梦身上。",
    { script: "std.retaliate-three" },
  ],
])("feature needs a name and an exact clause %s", (featureDesc, fields) => {
  const a = { featureName: "试验", featureDesc };
  expect(abilityTemplate(a).fields).toEqual(fields);
  check({ ...def, abilities: [{ id: "F1", name: a.featureName, ...fields }] });
  expect(abilityTemplate({ ...a, featureName: "none" })).toBeNull();
  expect(abilityTemplate({ ...a, featureDesc: featureDesc + "然后重洗牌库。" })).toBeNull();
});
test("unsupported factors, switch timing and target changes cannot silently pass", () => {
  expect(
    attackTemplate(atk("追加造成对手战斗宝可梦身上放置的伤害指示物数量×60伤害。", "30+")),
  ).toBeNull();
  expect(attackTemplate(atk(heads + "追加造成20伤害。", "10"))).toBeNull();
  for (const [tag, raw, text] of cases.filter((x) =>
    ["board_target", "switch_then_hit"].includes(x[0]),
  )) {
    const a = atk(text, raw),
      d = { ...def, attacks: [{ ...def.attacks[0], ...attackTemplate(a).fields }] };
    const rec = {
      valid: true,
      name: def.name,
      number: "1",
      category: "pokemon",
      facts: { stage: "basic" },
      attacks: [a],
      features: [],
    };
    expect(sameDefinition(rec, d)).toBeNull();
    if (tag === "board_target") d.attacks[0].targets.count = 2;
    else d.attacks[0].preDamageSwitch = "opponent";
    expect(sameDefinition(rec, d)).toBe("attacks.target_damage");
  }
});
test("a reviewed ID alone never authorizes a correction", () => {
  const shared = { id: 13927, commodityCode: "S", cardType: "1", yorenCode: "P025" };
  const row = {
    id: 13927,
    name: "皮卡丘",
    commodity_code: "S",
    card_type: "1",
    yoren_code: "P025",
    list_json: JSON.stringify({ ...shared, name: "皮卡丘" }),
    detail_json: JSON.stringify({ ...shared, cardName: "皮卡丘", abilityItemList: [atk("none")] }),
  };
  const parsed = parseRow(row);
  expect(parsed.valid).toBe(false);
  expect(parsed.review).toBeUndefined();
  expect(parsed.d.retreatCost).toBeUndefined();
  expect(classify(parsed)[1]).toEqual(["incomplete_identity"]);
});
if (process.env.OPD_M52A_SOURCE_SQLITE) {
  test("the frozen source binds all reviewed fields to unmodified raw bytes", () => {
    const data = rows({ db: process.env.OPD_M52A_SOURCE_SQLITE });
    const before = projection(data);
    const reviewed = data.map(parseRow).filter((r) => r.review);
    // Keep the 29 M7.9 reviews separate from the four later M7.21 B0 corrections.
    const b0 = reviewed.filter((r) => ["printed-badge", "ex-footer"].includes(r.review));
    expect(reviewed.filter((r) => !b0.includes(r))).toHaveLength(29);
    expect(
      b0.map((r) => [
        r.id,
        r.review,
        r.review === "printed-badge" ? r.d.specialCard : r.d.ruleText,
      ]),
    ).toEqual([
      ["cn:16870", "printed-badge", "8"],
      ["cn:16908", "printed-badge", "7"],
      ["cn:16936", "printed-badge", "6"],
      ["cn:19337", "ex-footer", "当宝可梦ex【昏厥】时，对手将拿取2张奖赏卡。"],
    ]);
    const embedded = reviewed.filter((r) => r.review === "embedded-ability");
    expect(embedded).toHaveLength(12);
    expect(new Set(embedded.map(signature)).size).toBe(3);
    for (const r of embedded) {
      expect(r.d.ruleText.split("|")).toHaveLength(2);
      expect(r.features).toEqual([
        {
          featureName: { Y1525: "原始之根", Y1526: "背盖守护", Y1686: "羽毛守护" }[r.gid],
          featureDesc: JSON.parse(r.raw.detail_json).ruleText.split("|")[1],
        },
      ]);
    }
    expect(
      reviewed.filter((r) => r.review === "retreat-1").map((r) => [r.id, r.facts.retreat]),
    ).toEqual([["cn:13927", 1]]);
    expect(
      reviewed.filter((r) => r.review === "blank-weakness" && r.facts.weakness === null),
    ).toHaveLength(16);
    for (const r of reviewed) {
      expect(r.valid).toBe(true);
      expect(parseRow({ ...r.raw, list_json: r.raw.list_json + " " }).valid).toBe(false);
    }
    expect(projection(data)).toBe(before);
  });
}
