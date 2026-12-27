import { expect, test } from "vitest";
import { matchDamageTemplate } from "./card-batch-damage-templates.mjs";
import { packageBodySchema } from "../packages/cards/dist/index.js";
const cases = [
  [
    "60",
    "这个招式的伤害，不计算对手战斗宝可梦身上所附加的效果。",
    { ignore: { defenderEffects: true } },
  ],
  [
    "30",
    "这个招式的伤害，不计算弱点、抗性以及对手战斗宝可梦身上所附加的效果。",
    { ignore: { defenderEffects: true, weakness: true, resistance: true } },
  ],
  [
    "30×",
    "造成这只宝可梦身上附着的能量数量×30伤害。",
    {
      damage: 0,
      damageExpr: { factor: 30, expr: { kind: "attached_energy_units", scope: "self" } },
    },
  ],
  [
    "60+",
    "追加造成这只宝可梦身上附着的【水】能量数量×20伤害。",
    {
      damage: 60,
      damageExpr: { factor: 20, expr: { kind: "attached_energy_units", attribute: 3 } },
    },
  ],
  [
    "10×",
    "造成这只宝可梦身上放置的伤害指示物数量×10伤害。",
    { damage: 0, damageExpr: { factor: 10, expr: { kind: "damage_counters" } } },
  ],
  [
    "50×",
    "造成对手战斗宝可梦【撤退】所需能量数量×50伤害。",
    { damage: 0, damageExpr: { factor: 50, expr: { kind: "effective_retreat" } } },
  ],
  [
    "200-",
    "这个招式的伤害，会被减少相当于这只宝可梦身上放置的伤害指示物数量×20的数值。",
    { damage: 200, damageExpr: { factor: -20 } },
  ],
  [
    "120-",
    "这个招式的伤害，会被减少相当于对手战斗宝可梦【撤退】所需能量数量×30的数值。",
    { damage: 120, damageExpr: { factor: -30 } },
  ],
  [
    "20×",
    "造成对手战斗宝可梦身上放置的伤害指示物数量×20伤害。",
    { damage: 0, script: "std.defender-counters-20" },
  ],
  [
    "30×",
    "造成自己所有宝可梦身上放有的「宝可梦道具」数量×30伤害。",
    { damage: 0, script: "std.own-tools-per-30" },
  ],
  [
    "50+",
    "如果对手的战斗宝可梦为进化宝可梦的话，则追加造成50伤害。",
    { damageExpr: { cond: { predicate: { kind: "any" } } } },
  ],
  [
    "60+",
    "如果对手的战斗宝可梦身上放置有伤害指示物的话，则追加造成60伤害。",
    { damageExpr: { cond: { predicate: { kind: "hasDamageCounters", value: true } } } },
  ],
  [
    "80+",
    "如果自己的备战宝可梦身上放置有伤害指示物的话，则追加造成80伤害。",
    {
      damageExpr: {
        cond: {
          zone: "bench",
          side: "self",
          predicate: { kind: "hasDamageCounters", value: true },
        },
      },
    },
  ],
  [
    "30+",
    "在上一个对手的回合，如果因为招式的伤害，而导致自己的宝可梦【昏厥】的话，则追加造成90伤害。",
    { damageExpr: { cond: { kind: "lost_on_last_opponent_turn", byAttackDamage: true } } },
  ],
  [
    "30+",
    "在上一个对手的回合，如果因为招式的伤害，而导致自己的【斗】宝可梦【昏厥】的话，则追加造成120伤害。",
    {
      damageExpr: {
        cond: {
          kind: "lost_on_last_opponent_turn",
          byAttackDamage: true,
          predicate: { kind: "attribute", value: 6 },
        },
      },
    },
  ],
  [
    "30+",
    "在上一个对手的回合，如果自己的宝可梦受到招式的伤害而【昏厥】的话，则追加造成80伤害。",
    { damageExpr: { cond: { kind: "lost_on_last_opponent_turn", byAttackDamage: true } } },
  ],
  [
    "10+",
    "如果对手的战斗宝可梦为【草】宝可梦的话，则追加造成30伤害。",
    { damageExpr: { cond: { predicate: { kind: "attribute", value: 1 } } } },
  ],
  [
    "120+",
    "如果这只宝可梦身上附着了2个及以上【草】能量的话，则追加造成120伤害。",
    { damageExpr: { cond: { kind: "gte", min: 2, expr: { attribute: 1 } } } },
  ],
  [
    "80+",
    "如果自己的备战区中有【钢】宝可梦的话，则追加造成80伤害。",
    { damageExpr: { cond: { zone: "bench", predicate: { kind: "attribute", value: 8 } } } },
  ],
  [
    "70+",
    "如果这只宝可梦身上放置有伤害指示物的话，则追加造成90伤害。",
    { damageExpr: { cond: { kind: "gte", expr: { kind: "damage_counters" } } } },
  ],
  [
    "80+",
    "如果场上有自己的竞技场的话，则追加造成80伤害。",
    { damageExpr: { cond: { kind: "own_stadium" } } },
  ],
  [
    "90+",
    "如果自己的剩余奖赏卡张数，比对手的剩余奖赏卡张数多的话，则追加造成90伤害。",
    { script: "std.prize-behind-90" },
  ],
  [
    "80+",
    "如果这只宝可梦身上放有「宝可梦道具」的话，则追加造成80伤害。",
    { script: "std.source-tool-80" },
  ],
  [
    "80+",
    "如果对手的战斗宝可梦身上放有「宝可梦道具」的话，则追加造成80伤害。",
    { script: "std.defender-tool-80" },
  ],
  [
    "90+",
    "如果这只宝可梦身上附着了特殊能量的话，则追加造成90伤害。",
    { script: "std.source-special-energy-90" },
  ],
  [
    "60+",
    "如果对手的战斗宝可梦处于【中毒】状态的话，则追加造成120伤害。",
    { script: "std.defender-poison-120" },
  ],
  [
    "10+",
    "如果对手的战斗宝可梦处于【灼伤】状态的话，则追加造成40伤害。",
    { script: "std.defender-burn-40" },
  ],
  [
    "90+",
    "如果对手的战斗宝可梦处于【混乱】状态的话，则追加造成90伤害。",
    { script: "std.defender-confusion-90" },
  ],
  [
    "20+",
    "如果对手的战斗宝可梦处于特殊状态的话，则追加造成70伤害。",
    { script: "std.defender-condition-70" },
  ],
  [
    "30+",
    "如果这只宝可梦处于特殊状态的话，则追加造成160伤害。",
    { script: "std.source-condition-160" },
  ],
  ["60+", "抛掷2次硬币，追加造成正面次数×30伤害。", { damage: 60, coin: { count: 2, per: 30 } }],
  [
    "50+",
    "抛掷硬币直到出现反面，追加造成正面次数×30伤害。",
    { damage: 50, coin: { count: "until_tails", per: 30 } },
  ],
];
const definition = {
  category: "pokemon",
  name: "试验",
  gameplayId: "damage",
  definitionId: "damage.v1",
  basic: true,
  stage: "basic",
  hp: 80,
  attribute: 11,
  retreat: 1,
  weakness: null,
  resistance: null,
  abilities: [],
};
test.each(cases)("damage template: %s %s", (raw, text, fields) => {
  const result = matchDamageTemplate(text, raw);
  expect(result?.fields).toMatchObject(fields);
  packageBodySchema.pick({ revisions: true }).parse({
    revisions: [
      {
        definition: {
          ...definition,
          attacks: [{ id: "D1", name: "试招", cost: [11], ...result.fields }],
        },
      },
    ],
  });
  expect(matchDamageTemplate(text + "然后重洗牌库。", raw)).toBeNull();
  expect(matchDamageTemplate("如果这只宝可梦在战斗场上，" + text, raw)).toBeNull();
  expect(
    matchDamageTemplate(
      text,
      raw.endsWith("×") || raw.endsWith("+") || raw.endsWith("-") ? "40" : "40+",
    ),
  ).toBeNull();
});
test("damage column multiplication coefficient and delayed conditional must match", () => {
  expect(matchDamageTemplate("造成这只宝可梦身上附着的能量数量×30伤害。", "40×")).toBeNull();
  expect(
    matchDamageTemplate(
      "如果因为招式的伤害，而导致自己的宝可梦【昏厥】的话，则追加造成90伤害。",
      "30+",
    ),
  ).toBeNull();
  expect(
    matchDamageTemplate(
      "在上一个对手的回合，如果对手的战斗宝可梦身上放置有伤害指示物的话，则追加造成60伤害。",
      "60+",
    ),
  ).toBeNull();
  expect(
    matchDamageTemplate("抛掷2次硬币，追加造成正面次数×30伤害。如果全为正面则回复30HP。", "60+"),
  ).toBeNull();
});

test.each([
  ["对手战斗宝可梦身上附着的能量数量", { kind: "attached_energy_units", scope: "opponent_active" }],
  ["对手所有宝可梦身上附着的能量数量", { kind: "attached_energy_units", scope: "opponent_board" }],
  [
    "对手所有宝可梦身上附着的【火】能量数量",
    { kind: "attached_energy_units", scope: "opponent_board", attribute: 2 },
  ],
  ["自己备战宝可梦数量", { kind: "bench_count", scope: "own" }],
  ["对手备战宝可梦数量", { kind: "bench_count", scope: "opponent" }],
  ["双方备战宝可梦数量", { kind: "bench_count", scope: "both" }],
  [
    "自己场上的宝可梦数量",
    { kind: "board_count", zone: "board", predicate: { kind: "category", value: "pokemon" } },
  ],
  [
    "自己场上【基础】宝可梦数量",
    { kind: "board_count", zone: "board", predicate: { kind: "basic", value: true } },
  ],
  [
    "自己场上【1阶进化】宝可梦数量",
    { kind: "board_count", zone: "board", predicate: { kind: "stage", value: "stage1" } },
  ],
  ["自己场上的进化宝可梦数量", { kind: "board_count", zone: "board", predicate: { kind: "any" } }],
  [
    "自己场上身上放置有伤害指示物的宝可梦数量",
    { kind: "board_count", zone: "board", predicate: { kind: "hasDamageCounters", value: true } },
  ],
  ["对手已经获得的奖赏卡张数", { kind: "taken_prizes", scope: "opponent" }],
  ["自己手牌张数", { kind: "zone_cards", zone: "hand", side: "self" }],
  ["对手手牌张数", { kind: "zone_cards", zone: "hand", side: "opponent" }],
])("additional complete count clause %s", (clause, expr) => {
  const text = "造成" + clause + "×20伤害。";
  expect(matchDamageTemplate(text, "20×")?.fields).toMatchObject({
    damage: 0,
    damageExpr: { kind: "mul", factor: 20, expr },
  });
  expect(matchDamageTemplate(text, "30×")).toBeNull();
  expect(matchDamageTemplate(text + "再重洗牌库。", "20×")).toBeNull();
});
