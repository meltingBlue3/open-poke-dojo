import { expect, test } from "vitest";
import { zoneAttackTemplate } from "./card-batch-zone-templates.mjs";
import { attackTemplate } from "./card-batch-templates.mjs";
import { packageBodySchema } from "../packages/cards/dist/index.js";
import { findScriptResolutionErrors } from "../packages/engine/dist/index.js";
import { DEFAULT_RULE_SCRIPTS } from "../packages/rules/dist/index.js";

const cases = [
  [
    "source_transfer",
    "70",
    "选择这只宝可梦身上附着的1个能量，转附于备战宝可梦身上。",
    { a5Effect: [{ id: "std.transfer-source-energy", params: { count: 1 } }] },
  ],
  [
    "source_transfer",
    "100",
    "选择这只宝可梦身上附着的1个基本能量，转附于备战宝可梦身上。",
    { a5Effect: [{ params: { count: 1, basicOnly: true } }] },
  ],
  [
    "source_transfer_all",
    "130",
    "将这只宝可梦身上附着的所有能量，转附于1只备战宝可梦身上。",
    { a5Effect: [{ params: { count: "all" } }] },
  ],
  [
    "source_transfer_all",
    "120",
    "将这只宝可梦身上附着的所有能量，以任意方式转附于备战宝可梦身上。",
    { a5Effect: [{ params: { count: "all", spread: true } }] },
  ],
  [
    "blind_discard",
    "120",
    "在不看对手手牌正面的前提下，选择其中1张放于弃牌区。",
    { a5Effect: [{ id: "std.blind-discard-hand" }] },
  ],
  [
    "blind_discard",
    "none",
    "在不看对手手牌正面的前提下，选择其中1张，放于弃牌区。",
    { a5Effect: [{ id: "std.blind-discard-hand" }] },
  ],
  [
    "rival_self_discard",
    "40",
    "对手选择对手自己的2张手牌，放于弃牌区。",
    { a5Effect: [{ kind: "move_hand", side: "opponent", count: 2 }] },
  ],
  [
    "refill_hand",
    "none",
    "从自己牌库上方抽取卡牌，直到自己的手牌变为7张为止。",
    { a5Effect: [{ kind: "draw_cards", count: { untilHand: 7 } }] },
  ],
  [
    "refill_hand",
    "20",
    "若希望，可从牌库上方抽取卡牌，直到自己的手牌变为6张为止。",
    { a5Effect: [{ kind: "optional", nodes: [{ count: { untilHand: 6 } }] }] },
  ],
  [
    "discard_redraw",
    "none",
    "将自己的手牌全部放于弃牌区，从牌库上方抽取6张卡牌。",
    {
      a5Effect: [
        { kind: "move_hand", count: "all" },
        { kind: "draw_cards", count: 6 },
      ],
    },
  ],
  [
    "discard_recover",
    "none",
    "选择自己弃牌区中最多4张宝可梦，在给对手看过之后，加入手牌。",
    { a5Effect: [{ filters: ["pokemon"], max: 4 }] },
  ],
  [
    "discard_recover",
    "none",
    "选择自己弃牌区中的1张支援者，在给对手看过之后，加入手牌。",
    { a5Effect: [{ filters: ["supporter"], max: 1 }] },
  ],
  [
    "discard_recover",
    "none",
    "选择自己弃牌区中最多2张物品，在给对手看过之后，加入手牌。",
    { a5Effect: [{ filters: ["item"], max: 2 }] },
  ],
  [
    "discard_recover",
    "none",
    "选择自己弃牌区中最多2张基本能量，在给对手看过之后，加入手牌。",
    { a5Effect: [{ filters: ["basic_energy"], max: 2 }] },
  ],
  [
    "discard_recover",
    "none",
    "选择自己弃牌区中的1张训练家，在给对手看过之后，加入手牌。",
    { a5Effect: [{ filters: ["trainer"], max: 1 }] },
  ],
  [
    "deck_basic_attach",
    "none",
    "选择自己牌库中最多2张基本能量，以任意方式附着于自己的宝可梦身上。并重洗牌库。",
    { a5Effect: [{ kind: "attach_deck_energy", max: 2 }, { kind: "shuffle_deck" }] },
  ],
  [
    "deck_basic_attach",
    "130",
    "选择自己牌库中最多2张基本能量，附着于自己的1只宝可梦身上。并重洗牌库。",
    { a5Effect: [{ sameHost: true }, { kind: "shuffle_deck" }] },
  ],
  [
    "deck_basic_attach",
    "none",
    "选择自己牌库中的1张「基本【雷】能量」，附着于这只宝可梦身上。并重洗牌库。",
    { a5Effect: [{ attribute: 4, toSource: true }, { kind: "shuffle_deck" }] },
  ],
  [
    "deck_basic_attach",
    "none",
    "选择自己牌库中1张「基本【水】能量」，附着于自己的宝可梦身上。并重洗牌库。",
    { a5Effect: [{ attribute: 3, max: 1 }, { kind: "shuffle_deck" }] },
  ],
  [
    "deck_basic_attach",
    "none",
    "选择自己牌库中最多2张「基本【水】能量」，附着于自己的1只【基础】宝可梦身上。并重洗牌库。",
    {
      a5Effect: [
        { attribute: 3, sameHost: true, hostPredicate: { kind: "stage", value: "basic" } },
        { kind: "shuffle_deck" },
      ],
    },
  ],
  [
    "deck_basic_attach",
    "50",
    "选择自己牌库中最多2张「基本【雷】能量」，以任意方式附着于备战宝可梦身上。并重洗牌库。",
    { a5Effect: [{ attribute: 4, hostZone: "bench" }, { kind: "shuffle_deck" }] },
  ],
  [
    "deck_basic_attach",
    "40",
    "选择自己牌库中最多2张基本能量，以任意方式附着于自己的「未来」宝可梦身上。并重洗牌库。",
    { a5Effect: [{ hostTrait: "future" }, { kind: "shuffle_deck" }] },
  ],
  [
    "discard_attach",
    "30",
    "选择自己弃牌区中最多2张「基本【火】能量」，附着于这只宝可梦身上。",
    {
      a5Effect: [
        {
          kind: "attach_effect_energy",
          zone: "discard",
          min: 1,
          max: 2,
          target: "source",
          attribute: 2,
        },
      ],
    },
  ],
  [
    "discard_attach",
    "20",
    "选择自己弃牌区中的1张「基本【草】能量」，附着于备战宝可梦身上。",
    { a5Effect: [{ target: "bench", attribute: 1 }] },
  ],
  [
    "discard_attach",
    "none",
    "选择自己弃牌区中最多2张「基本【草】能量」，附着于自己的1只宝可梦身上。",
    { a5Effect: [{ target: "board", sameHost: true }] },
  ],
  [
    "discard_attach",
    "50",
    "选择自己弃牌区中最多2张「基本【斗】能量」，以任意方式附着于备战宝可梦身上。",
    { a5Effect: [{ target: "bench", max: 2, attribute: 6 }] },
  ],
  [
    "discard_attach",
    "20",
    "选择自己弃牌区中的1张「基本【火】能量」，附着于自己的【龙】宝可梦身上。",
    { a5Effect: [{ target: "board", hostAttribute: 10 }] },
  ],
  [
    "discard_attach",
    "30",
    "选择自己弃牌区中的1张能量，附着于这只宝可梦身上。",
    { a5Effect: [{ target: "source", anyEnergy: true }] },
  ],
  [
    "discard_attach_same_bench",
    "none",
    "选择自己弃牌区中最多2张基本能量，附着于1只备战宝可梦身上。",
    { a5Effect: [{ id: "std.attach-discard-two-one-bench" }] },
  ],
  [
    "strip_before_damage",
    "20",
    "在造成伤害前，将放于对手战斗宝可梦身上的「宝可梦道具」放于弃牌区。",
    { preDamageEffect: [{ kind: "remove_field_card", all: true, scope: "opponent_active" }] },
  ],
  [
    "lock_chosen_attack",
    "30",
    "选择对手战斗宝可梦所拥有的1个招式。在下一个对手的回合，受到这个招式影响的宝可梦将无法使用被选择的招式。",
    { a5Effect: [{ id: "lock.attack" }] },
  ],
  [
    "attack_name_count",
    "20×",
    "造成自己弃牌区中，拥有招式「团结之翼」的宝可梦的张数×20伤害。",
    {
      damage: 0,
      damageExpr: {
        factor: 20,
        expr: {
          kind: "zone_cards",
          zone: "discard",
          predicate: { kind: "hasAttackName", value: "团结之翼" },
        },
      },
    },
  ],
  [
    "attack_name_count",
    "70×",
    "造成自己场上的拥有招式「轮唱」的宝可梦数量×70伤害。",
    {
      damage: 0,
      damageExpr: {
        factor: 70,
        expr: {
          kind: "board_count",
          zone: "board",
          predicate: { kind: "hasAttackName", value: "轮唱" },
        },
      },
    },
  ],
];
const atk = (abilityText, abilityDamage) => ({
  abilityCost: "11",
  abilityName: "试招",
  abilityText,
  abilityDamage,
});
test.each(cases)("%s %s %s: full sentence plus matching damage", (tag, raw, t, expected) => {
  const actual = attackTemplate(atk(t, raw));
  expect(actual).toMatchObject({ tag, fields: expected });
  expect(zoneAttackTemplate(t, raw)).toEqual(actual);
  const definition = {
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
    attacks: [{ id: "D1", name: "试招", cost: [11], ...actual.fields }],
    abilities: [],
  };
  packageBodySchema.pick({ revisions: true }).parse({ revisions: [{ definition }] });
  expect(
    findScriptResolutionErrors(
      { definitions: { demo: definition } },
      undefined,
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toEqual([]);
  expect(attackTemplate(atk(t + "从自己的牌库上方抽取1张卡牌。", raw))).toBeNull();
  expect(zoneAttackTemplate(t, raw.endsWith("×") ? "20+" : "20×")).toBeNull();
});
test.each([
  ["选择这只宝可梦身上附着的3个能量，转附于1只备战宝可梦身上。", "210"],
  ["选择这只宝可梦身上附着的2个【恶】能量，转附于1只备战宝可梦身上。", "70"],
  ["选择自己弃牌区中最多2张「基本【4】能量」，附着于1只备战宝可梦身上。", "none"],
  ["选择自己牌库中最多2张基本能量，以任意方式附着于自己的宝可梦身上。", "none"],
  ["造成自己场上的拥有招式「轮唱」的宝可梦数量×70伤害。", "40×"],
  ["在不看对手手牌正面的前提下，选择其中2张放于弃牌区。", "20"],
  ["选择自己弃牌区中的2张宝可梦，在给对手看过之后，加入手牌。", "none"],
])("refuse uncertain/extra mechanics and mismatched damage: %s", (t, raw) => {
  expect(zoneAttackTemplate(t, raw)).toBeNull();
});
