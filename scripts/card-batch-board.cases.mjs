import { expect, test } from "vitest";
import { packageBodySchema } from "../packages/cards/dist/index.js";
import { findScriptResolutionErrors } from "../packages/engine/dist/index.js";
import { DEFAULT_RULE_SCRIPTS } from "../packages/rules/dist/index.js";
import { boardAttackTemplate } from "./card-batch-board-templates.mjs";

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
  abilities: [],
};
const cases = [
  [
    "discard_attached_energy",
    "60",
    "将这只宝可梦身上附着的能量，全部放于弃牌区。",
    { a5Effect: [{ count: "all", target: "active" }] },
  ],
  [
    "discard_attached_energy",
    "60",
    "将这只宝可梦身上附着的能量全部放于弃牌区。",
    { a5Effect: [{ count: "all", target: "active" }] },
  ],
  [
    "cannot_retreat",
    "50",
    "在下一个对手的回合受到这个招式影响的宝可梦无法撤退。",
    { a5Effect: [{ modifier: { kind: "cannot_retreat" } }] },
  ],
  [
    "optional_switch",
    "30",
    "若希望，可将这只宝可梦与备战宝可梦互换。",
    { a5Effect: [{ condition: "has_bench", then: [{ kind: "optional" }] }] },
  ],
  [
    "optional_discard_stadium",
    "30",
    "若希望，可将场上的竞技场放于弃牌区。",
    { a5Effect: [{ kind: "optional", nodes: [{ targets: ["stadium"] }] }] },
  ],
  [
    "discard_stadium",
    "none",
    "将场上的竞技场放于弃牌区。",
    { a5Effect: [{ targets: ["stadium"], destination: "discard" }] },
  ],
  [
    "discard_special_energy",
    "30",
    "选择对手战斗宝可梦身上附着的1个特殊能量，放于弃牌区。",
    { a5Effect: [{ specialOnly: true, count: 1 }] },
  ],
  [
    "discard_typed_energy",
    "40",
    "选择这只宝可梦身上附着的2个【草】能量，放于弃牌区。",
    { a5Effect: [{ id: "std.discard-source-typed-energy", params: { amount: 2, attribute: 1 } }] },
  ],
  [
    "heal_selected",
    "none",
    "回复自己1只宝可梦「30」HP。",
    { a5Effect: [{ id: "std.heal-selected-pokemon", params: { amount: 30, benchOnly: false } }] },
  ],
  [
    "heal_selected",
    "none",
    "回复自己1只备战宝可梦「120」HP。",
    { a5Effect: [{ id: "std.heal-selected-pokemon", params: { amount: 120, benchOnly: true } }] },
  ],
  [
    "heal_team",
    "none",
    "将自己所有宝可梦的HP，各回复「20」。",
    { a5Effect: [{ target: "own_board", amount: 20 }] },
  ],
  [
    "heal_team",
    "20",
    "回复自己所有宝可梦的HP各「10」。",
    { a5Effect: [{ target: "own_board", amount: 10 }] },
  ],
  [
    "heal_all_selected_bench",
    "none",
    "将自己的1只备战宝可梦的HP，全部回复。",
    { a5Effect: [{ kind: "heal", target: "bench", amount: "all", count: 1 }] },
  ],
  [
    "sleep_then_heal",
    "none",
    "令这只宝可梦陷入【睡眠】状态。回复这只宝可梦「30」HP。",
    { a5Effect: [{ spec: { kind: "sleep" } }, { target: "source", amount: 30 }] },
  ],
  [
    "bench_extra_all",
    "110",
    "给对手所有的备战宝可梦，也各造成10伤害。[备战宝可梦不计算弱点、抗性。]",
    { targets: { all: true, benchDamage: 10 } },
  ],
  [
    "recoil_bench_all",
    "130",
    "给自己所有的备战宝可梦，也各造成30伤害。[备战宝可梦不计算弱点、抗性。]",
    { recoil: { bench: 30 } },
  ],
  [
    "bench_extra",
    "90",
    "给对手的2只备战宝可梦，也各造成30伤害。[备战宝可梦不计算弱点、抗性。]",
    { targets: { count: 2, benchDamage: 30 } },
  ],
  [
    "bench_extra",
    "100",
    "给对手的1只备战宝可梦也造成30伤害。[备战宝可梦不计算弱点、抗性。]",
    { targets: { count: 1, benchDamage: 30 } },
  ],
  [
    "allocate_counters",
    "90",
    "将2个伤害指示物，以任意方式放置于对手的备战宝可梦身上。",
    { a5Effect: [{ kind: "allocate_damage_counters", zone: "bench", total: 2 }] },
  ],
  [
    "allocate_counters",
    "none",
    "将4个伤害指示物，以任意方式放置于对手的宝可梦身上。",
    { a5Effect: [{ kind: "allocate_damage_counters", zone: "board", total: 4 }] },
  ],
];
test.each(cases)("board template %s checks damage %s and full text %s", (tag, raw, t, fields) => {
  const result = boardAttackTemplate(t, raw);
  expect(result).toMatchObject({ tag, fields });
  const definition = {
    ...def,
    attacks: [{ id: "D1", name: "试招", cost: [11], ...result.fields }],
  };
  packageBodySchema.pick({ revisions: true }).parse({ revisions: [{ definition }] });
  expect(
    findScriptResolutionErrors(
      { definitions: { demo: definition } },
      undefined,
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toEqual([]);
  expect(boardAttackTemplate(t + "然后，抽取1张卡牌。", raw)).toBeNull();
  expect(boardAttackTemplate("若对手的手牌为0张的话，" + t, raw)).toBeNull();
  for (const changed of ["20+", "20×", "20-"]) expect(boardAttackTemplate(t, changed)).toBeNull();
});
test.each([
  ["回复自己1只备战宝可梦「15」HP。", "none"],
  ["将1个伤害指示物，以任意方式放置于双方的宝可梦身上。", "none"],
  ["给自己的1只备战宝可梦，也造成40伤害。[备战宝可梦不计算弱点、抗性。]", "130"],
  ["选择这只宝可梦身上附着的1个【草】能量，放回手牌。", "40"],
  ["回复这只宝可梦与给对手战斗宝可梦造成的伤害相同数值的HP。", "30"],
  ["给对手的2只备战宝可梦，也造成30伤害。[备战宝可梦不计算弱点、抗性。]", "90"],
])("board template defers unsupported exact clauses %s", (text, raw) =>
  expect(boardAttackTemplate(text, raw)).toBeNull(),
);

test.each([
  [
    "active_counters",
    "none",
    "给对手的战斗宝可梦身上，放置7个伤害指示物。",
    { a5Effect: [{ id: "std.place-opposing-active-counters", params: { count: 7 } }] },
  ],
  [
    "target_counters",
    "none",
    "给对手的1只宝可梦身上，放置3个伤害指示物。",
    {
      a5Effect: [
        { kind: "select_target", zone: "board" },
        { kind: "place_counter", count: 3 },
      ],
    },
  ],
  [
    "opposing_board_counters",
    "none",
    "给对手所有的宝可梦身上，各放置2个伤害指示物。",
    {
      a5Effect: [
        { kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 2 }] },
      ],
    },
  ],
  [
    "condition_and_retreat_lock",
    "10",
    "令对手的战斗宝可梦陷入【中毒】状态。在下一个对手的回合，受到这个招式影响的宝可梦，无法撤退。",
    {
      a5Effect: [
        { kind: "condition", side: "opponent", spec: { kind: "poison" } },
        { modifier: { kind: "cannot_retreat" } },
      ],
    },
  ],
])("board compound/precise target %s accounts for %s %s", (tag, raw, t, fields) => {
  const result = boardAttackTemplate(t, raw);
  expect(result).toMatchObject({ tag, fields });
  const definition = {
    ...def,
    attacks: [{ id: "D1", name: "试招", cost: [11], ...result.fields }],
  };
  packageBodySchema.pick({ revisions: true }).parse({ revisions: [{ definition }] });
  expect(
    findScriptResolutionErrors(
      { definitions: { demo: definition } },
      undefined,
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toEqual([]);
  expect(boardAttackTemplate(t + "然后，抽取1张卡牌。", raw)).toBeNull();
  expect(boardAttackTemplate(t, "20+")).toBeNull();
});
