import { expect, test } from "vitest";
import { packageBodySchema } from "../packages/cards/dist/index.js";
import { turnAttackTemplate } from "./card-batch-turn-templates.mjs";
import { sameDefinition } from "./card-batch-facts.mjs";
import { matchDamageTemplate } from "./card-batch-damage-templates.mjs";
const definition = {
  category: "pokemon",
  name: "示例",
  gameplayId: "turn",
  definitionId: "turn.v1",
  basic: true,
  stage: "basic",
  hp: 80,
  attribute: 11,
  retreat: 1,
  weakness: null,
  resistance: null,
  abilities: [],
};
const cases = [
  [
    "mill_variant",
    "20",
    "将自己牌库上方的2张卡牌放于弃牌区。",
    { a5Effect: [{ id: "resource.discard_top", params: { count: 2 } }] },
  ],
  [
    "mill_variant",
    "none",
    "将对手牌库上方的1张卡牌放于弃牌区。",
    { damage: 0, a5Effect: [{ id: "rules.discard-opponent-top", params: { count: 1 } }] },
  ],
  [
    "draw_both",
    "30",
    "双方玩家，各从牌库上方抽取2张卡牌。",
    { a5Effect: [{ kind: "draw_cards", side: "both", count: 2 }] },
  ],
  [
    "order_top",
    "30",
    "查看自己牌库上方3张卡牌后，以任意顺序重新排列，放回牌库上方。",
    { a5Effect: [{ kind: "look_top", count: 3, side: "self", reorder: true }] },
  ],
  [
    "order_top",
    "none",
    "查看对手牌库上方3张卡牌后，以任意顺序重新排列，放回牌库上方。",
    { a5Effect: [{ kind: "look_top", count: 3, side: "opponent", reorder: true }] },
  ],
  [
    "inspect_optional_mill",
    "none",
    "查看自己牌库上方1张卡牌后，放回原处。若希望，可以将那张卡牌放于弃牌区。",
    { a5Effect: [{ kind: "behavior", id: "std.choose-discard-top" }] },
  ],
  [
    "take_or_redraw",
    "none",
    "查看自己牌库上方1张卡牌。将那张卡牌加入手牌。或者，将那张卡牌放于弃牌区，从自己牌库上方抽取1张卡牌。",
    { a5Effect: [{ kind: "look_top", count: 1, discardAndDraw: true }] },
  ],
  [
    "evolve_source",
    "none",
    "从自己牌库中选择1张，从这只宝可梦进化而来的卡牌，放于这只宝可梦身上进行进化。并重洗牌库。",
    {
      a5Effect: [
        { kind: "evolve_from_deck", target: "source", ignoreTiming: true },
        { kind: "shuffle_deck" },
      ],
    },
  ],
  [
    "opening_evolution",
    "none",
    "这个招式，即使是先攻玩家的最初回合也可以使用。选择自己牌库中1张，从这只宝可梦进化而来的卡牌，放于这只宝可梦身上进行进化。并重洗牌库。",
    {
      requirements: { firstTurn: true },
      a5Effect: [
        { kind: "evolve_from_deck", target: "source", ignoreTiming: true },
        { kind: "shuffle_deck" },
      ],
    },
  ],
  [
    "lock_without_comma",
    "30",
    "在下一个对手的回合，受到这个招式影响的宝可梦无法使用招式。",
    {
      a5Effect: [
        {
          kind: "modifier",
          side: "opponent",
          modifier: {
            kind: "cannot_attack",
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
            value: 1,
          },
        },
      ],
    },
  ],
  [
    "coin_gust",
    "none",
    "抛掷1次硬币，如果为正面，则选择对手的1只备战宝可梦，将其与战斗宝可梦互换。",
    {
      a5Effect: [
        {
          kind: "random_branch",
          heads: [{ kind: "switch_active", side: "opponent", target: "bench" }],
          tails: [],
        },
      ],
    },
  ],
  [
    "coin_heal",
    "10",
    "抛掷1次硬币，如果为正面，则回复这只宝可梦「30」HP。",
    {
      a5Effect: [
        {
          kind: "random_branch",
          heads: [{ kind: "heal", target: "source", amount: 30 }],
          tails: [],
        },
      ],
    },
  ],
];
test.each(cases)("%s full clause %s %s", (tag, raw, text, fields) => {
  const result = turnAttackTemplate(text, raw);
  expect(result).toMatchObject({ tag, fields });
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
  expect(turnAttackTemplate(text + "然后，抽取1张卡牌。", raw)).toBeNull();
  expect(turnAttackTemplate("在下一个自己的回合，" + text, raw)).toBeNull();
  for (const wrong of ["30+", "20×", "50-", "0"])
    expect(turnAttackTemplate(text, wrong)).toBeNull();
});
test("pure N× projection requires complete executable fields, not just zero base", () => {
  const a = {
    abilityName: "试招",
    abilityCost: "11",
    abilityDamage: "30×",
    abilityText: "造成这只宝可梦身上附着的能量数量×30伤害。",
  };
  const rec = {
    valid: true,
    number: "001/001",
    category: "pokemon",
    name: definition.name,
    facts: { stage: "basic" },
    features: [],
    attacks: [a],
  };
  const exact = {
    id: "D1",
    name: a.abilityName,
    cost: [11],
    ...matchDamageTemplate(a.abilityText, a.abilityDamage).fields,
  };
  const compare = (attack) => sameDefinition(rec, { ...definition, attacks: [attack] });
  expect(compare(exact)).toBeNull();
  expect(compare({ ...exact, damageExpr: { ...exact.damageExpr, factor: 40 } })).toBe(
    "attacks.multiplier",
  );
  expect(compare({ ...exact, a5Effect: [{ kind: "draw_cards", count: 1 }] })).toBe(
    "attacks.multiplier",
  );
  expect(compare({ ...exact, damageExpr: undefined })).toBe("attacks.multiplier");
});
