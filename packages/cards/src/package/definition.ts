import { z } from "zod";
import { searchBuckets, type CardDefinition, type EffectNode } from "@open-poke-dojo/engine";

// JSON has no nominal IDs. Validate each field before crossing into the engine.
export const identifier = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u)
  .refine((s) => !(s in Object.prototype));
const name = z.string().min(1).max(160);
const count = z.number().int().min(1).max(1000);
const natural = z.number().int().min(0).max(10000);
const energy = count.max(11);
const flag = z.boolean().optional();
const side = z.enum(["self", "opponent"]);
const drawSide = z.enum(["self", "opponent", "both"]).optional();
const tag = z.enum([
  "ex",
  "V",
  "VSTAR",
  "VMAX",
  "V-UNION",
  "GX",
  "radiant",
  "ace_spec",
  "prism_star",
  "future",
  "ancient",
  "rapid_strike",
  "single_strike",
  "fusion_strike",
  "tera",
]);
const modifier = z.strictObject({
  kind: z.enum([
    "damage_out",
    "damage_in",
    "max_hp",
    "retreat_delta",
    "bench_limit",
    "tool_limit",
    "suppress_abilities",
    "suppress_special_energy",
    "cannot_attack",
    "cannot_retreat",
    "cannot_play_stadium",
    "cannot_play_item",
    "extra_prize",
    "zero_prize",
  ]),
  scope: z.enum(["entity", "seat", "global", "active", "bench"]),
  duration: z.enum([
    "while_in_play",
    "while_active",
    "until_end_of_own_turn",
    "until_end_of_opponent_next_turn",
    "until_end_of_next_turn_of",
    "until_attack_end",
  ]),
  value: z.number().int().safe(),
  nextTurnOf: z.enum(["A", "B"]).optional(),
  filter: z
    .strictObject({
      basic: flag,
      ruleBox: flag,
      excludeTrait: tag.optional(),
      excludeSlotId: identifier.optional(),
      pokemonType: energy.optional(),
      sourceSlotId: identifier.optional(),
    })
    .optional(),
});
const condition = z.strictObject({
  kind: z.enum(["sleep", "burn", "paralysis", "confusion", "poison"]),
  counters: count.optional(),
  coinsRequired: count.optional(),
  headsRequired: count.optional(),
});
const filter = z.enum([...searchBuckets, "pokemon", "trainer", "basic_energy", "no_rule_pokemon"]);
const node: z.ZodType<EffectNode> = z.lazy(() => {
  const schema = z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.enum([
        "force_tails",
        "discard_energy",
        "reset_prizes",
        "restore_prizes",
        "transfer_energy",
        "return_opponent",
        "designate",
        "trainer_lock",
        "gx_survival",
        "clear_poison",
        "clear_conditions",
        "return_bench",
        "return_pokemon",
        "extra_turn",
        "heal_all",
        "shuffle_deck",
        "discard_hand",
        "discard_source",
        "shuffle_opponent_hand_card",
        "knock_out_source",
      ]),
    }),
    z.strictObject({ kind: z.literal("prize_swap"), i: natural.max(5), j: natural.max(5) }),
    z.strictObject({ kind: z.literal("rps"), reward: z.enum(["draw", "protect"]) }),
    z.strictObject({
      kind: z.literal("borrow"),
      from: z.enum(["own_hand", "rival_hand", "rival_discard"]),
    }),
    z.strictObject({
      kind: z.literal("end_requirement"),
      match: z.enum(["exempt", "other_exempt"]),
    }),
    z.strictObject({
      kind: z.literal("coins"),
      count,
      offerAfter: natural.optional(),
      designated: flag,
      forced: flag,
    }),
    z.strictObject({ kind: z.literal("modifier"), side, modifier }),
    z.strictObject({ kind: z.literal("condition"), spec: condition, side }),
    z.strictObject({
      kind: z.literal("devolve"),
      destination: z.enum(["hand", "deck", "discard"]).optional(),
    }),
    z.strictObject({
      kind: z.enum(["attach_discard", "detach"]),
      target: natural,
      index: natural,
    }),
    z.strictObject({ kind: z.enum(["sequence", "batch", "optional"]), nodes: z.array(node) }),
    z.strictObject({
      kind: z.literal("conditional"),
      condition: z.enum(["has_hand", "has_deck", "has_bench"]),
      then: z.array(node),
      otherwise: z.array(node).optional(),
    }),
    z.strictObject({
      kind: z.enum(["choose_one", "choose_order"]),
      branches: z.array(z.array(node)).min(1),
    }),
    z.strictObject({ kind: z.literal("repeat"), count, nodes: z.array(node) }),
    z.strictObject({ kind: z.literal("for_each"), side, nodes: z.array(node) }),
    z.strictObject({
      kind: z.literal("random_branch"),
      heads: z.array(node),
      tails: z.array(node),
    }),
    z.strictObject({ kind: z.literal("dependent"), step: natural, nodes: z.array(node) }),
    z.strictObject({
      kind: z.enum(["pay_discard_cost", "reveal_shuffle", "place_counter"]),
      count,
    }),
    z.strictObject({
      kind: z.literal("return_hand"),
      side: drawSide,
      destination: z.enum(["bottom", "deck"]),
    }),
    z.strictObject({
      kind: z.literal("draw_cards"),
      side: drawSide,
      count: z.union([
        count,
        z.literal("remaining_prizes"),
        z.strictObject({ untilHand: count }),
        z.strictObject({ whenRemaining: natural.max(6), then: count, otherwise: count }),
      ]),
    }),
    z.strictObject({
      kind: z.literal("look_top"),
      count,
      filter: z.literal("supporter").optional(),
    }),
    z.strictObject({
      kind: z.literal("attach_deck_energy"),
      max: count,
      attribute: energy,
      namePrefix: name,
    }),
    z.strictObject({ kind: z.literal("evolve_bench"), max: count }),
    z.strictObject({
      kind: z.literal("search_deck"),
      namePrefix: name.optional(),
      max: count.optional(),
      filter: z.union([filter, z.literal("bench_basic")]).optional(),
      maxHp: count.optional(),
      noRuleBox: flag,
      buckets: z
        .enum(searchBuckets)
        .array()
        .min(1)
        .max(searchBuckets.length)
        .refine((b) => new Set(b).size === b.length)
        .optional(),
      reveal: flag,
    }),
    z.strictObject({ kind: z.literal("bench_from_discard"), name, max: count }),
    z.strictObject({
      kind: z.literal("recover_discard"),
      filters: filter.array().min(1),
      destination: z.enum(["hand", "deck"]),
      max: count,
    }),
    z.strictObject({
      kind: z.literal("switch_active"),
      side,
      target: z.enum(["active", "bench"]),
      chooser: side.optional(),
    }),
    z.strictObject({ kind: z.literal("move_counters"), max: count }),
    z.strictObject({
      kind: z.literal("allocate_damage_counters"),
      total: count,
      perTarget: count.optional(),
      optional: flag,
    }),
    z.strictObject({
      kind: z.literal("dispose_in_use"),
      destination: z.enum(["discard", "lost_zone"]).optional(),
    }),
    z.strictObject({
      kind: z.literal("select_cards"),
      zone: z.enum(["hand", "discard", "bench"]),
      min: natural,
      max: count,
    }),
    z.strictObject({
      kind: z.literal("select_target"),
      side,
      zone: z.enum(["active", "bench", "board"]),
    }),
  ]);
  return schema.refine((n) => {
    if (n.kind !== "search_deck") return true;
    if (n.namePrefix && n.filter !== "pokemon") return false;
    if (n.noRuleBox !== undefined && n.filter !== "bench_basic") return false;
    if (n.buckets) return n.max === undefined && n.filter === undefined && n.maxHp === undefined;
    return n.max !== undefined && (n.maxHp === undefined || n.filter === "bench_basic");
  }, "Invalid search limits");
}) as unknown as z.ZodType<EffectNode>;
const powerKind = z.enum(["vstar", "gx"]).optional();
const ability = z
  .strictObject({
    id: identifier,
    name,
    powerKind,
    knockoutCounters: count.optional(),
    weaknessOverride: z
      .strictObject({ targetAttribute: energy, attribute: energy, factor: count })
      .optional(),
    reduceColorlessByOpponentPrizes: identifier.optional(),
    activation: z
      .strictObject({
        trigger: z.enum(["manual", "hand_to_bench", "hand_evolution"]),
        position: z.enum(["active", "bench"]).optional(),
        requiresEnergy: energy.optional(),
        afterOpponentKnockout: flag,
        effect: node.array().min(1),
      })
      .optional(),
    quota: z.union([z.literal("entity"), z.strictObject({ group: identifier })]).optional(),
    rule: z
      .enum([
        "block_items_and_tools",
        "checkup_counters_on_abilities",
        "free_basic_retreat",
        "opposing_basics",
        "festival",
        "repeat",
        "harmony",
        "embrace",
        "gas",
        "basic_lock",
        "survive",
        "rewrite",
        "poison_sac",
        "sleep_heal",
        "nightmare",
        "double_sleep",
        "burn_lock",
        "rps_block",
        "reroll",
        "exempt",
        "other_exempt",
      ])
      .optional(),
    mechanic: z
      .enum([
        "stadium_lock",
        "devolve",
        "heal",
        "search",
        "expand_tools",
        "suppress_box",
        "suppress_active",
      ])
      .optional(),
  })
  .refine(
    (x) =>
      x.knockoutCounters !== undefined ||
      x.activation !== undefined ||
      x.rule !== undefined ||
      x.mechanic !== undefined ||
      x.weaknessOverride !== undefined ||
      x.reduceColorlessByOpponentPrizes !== undefined,
    "missing ability behavior",
  );
const attack = z
  .strictObject({
    copyOpponentAttack: flag,
    id: identifier,
    name,
    powerKind,
    damage: natural,
    cost: energy.array(),
    a5Effect: node.array().optional(),
    requiresSupporter: identifier.optional(),
    benchDamage: count.multipleOf(10).optional(),
    damageTarget: z.literal("any_opponent").optional(),
    damageBonus: z
      .union([
        z.strictObject({
          kind: z.enum(["self_counters", "both_benches", "opponent_energy"]),
          per: count,
        }),
        z.strictObject({ kind: z.literal("extra_energy"), units: count, damage: count }),
      ])
      .optional(),
    preDamageSwitch: side.optional(),
    requiresBench: flag,
    rpsDamage: flag,
    firstTurn: flag,
    failOnTails: flag,
    discardBefore: flag,
    externalCheck: flag,
  })
  .refine((move) => !(move.benchDamage && move.damageTarget), "Choose one damage targeting mode");
const units = energy.array().min(1).array().min(1);
const base = {
  gameplayId: identifier,
  definitionId: identifier,
  name,
  ruleTags: tag.array().optional(),
  hasRuleBox: flag,
  immuneConditions: flag,
  cannotRetreat: flag,
  prizes: count.max(6).optional(),
  energyProfile: z
    .strictObject({
      units,
      override: z
        .strictObject({ when: z.enum(["other_special_energy", "stage2"]), units })
        .optional(),
      text: z.enum(["jet", "recycle", "reversal", "turbo"]).optional(),
    })
    .optional(),
  asAttachment: z.enum(["special_energy", "pokemon_tool"]).optional(),
  hostName: name.optional(),
  prizeDelta: z.number().int().safe().optional(),
  festivalGrounds: flag,
  supporterKey: identifier.optional(),
  setup: z.enum(["second", "active", "ban", "optional"]).optional(),
  prizeEffect: z.enum(["bonus", "coin", "dream"]).optional(),
  survivalTool: flag,
  boomerang: flag,
  forest: flag,
  burnLock: flag,
  retreatReduction: count.optional(),
  hpBonus: z.number().int().safe().optional(),
  hpBonusBasicOnly: flag,
  damageOut: z.number().int().safe().optional(),
  preserveOnEvolution: z
    .enum(["sleep", "poison", "burn", "confusion", "paralysis"])
    .array()
    .optional(),
  grant: ability.optional(),
  grantedAttacks: attack.array().optional(),
  discardAtTurnEnd: flag,
  stadiumRule: z.enum(["expand", "shrink", "suppress_energy", "suppress_tools"]).optional(),
  candy: flag,
};
const pokemon = z.strictObject({
  ...base,
  category: z.literal("pokemon"),
  basic: z.boolean(),
  hp: count,
  attribute: energy,
  retreat: natural,
  stage: z.enum(["basic", "stage1", "stage2", "vstar", "vmax", "vunion"]).optional(),
  evolvesFrom: name.optional(),
  skipFrom: name.optional(),
  vunionGroup: identifier.optional(),
  vunionPart: count.max(4).optional(),
  protections: z
    .strictObject({
      preventAttackDamage: flag,
      preventAttackEffects: flag,
      preventTrainerEffects: flag,
      blockBurnCure: flag,
      preventSwitch: flag,
    })
    .optional(),
  weakness: z.strictObject({ attribute: energy, factor: count }).nullable(),
  resistance: z.strictObject({ attribute: energy, amount: natural }).nullable(),
  attacks: attack.array(),
  abilities: ability.array(),
});
export const definition = z.discriminatedUnion("category", [
  pokemon,
  z.strictObject({
    ...base,
    category: z.literal("trainer"),
    asPokemon: pokemon.optional(),
    subtype: z.enum(["item", "supporter", "pokemon_tool", "stadium"]),
    requires: z.enum([
      "deck",
      "hand_or_deck",
      "either_hand",
      "bench",
      "opponent_bench",
      "either_bench",
      "none",
    ]),
    pairPlayCount: z.literal(2).optional(),
    requiresMoreRemainingPrizes: flag,
    effect: node.array(),
  }),
  z.strictObject({
    ...base,
    category: z.literal("energy"),
    basic: z.boolean(),
    provides: energy.array().min(1).optional(),
  }),
]) as unknown as z.ZodType<CardDefinition>;

// The JSON reader limits source size and nesting. A short legal tree can still
// expand into a very large number of interpreter frames or coin flips.
export function checkEffectWork(nodes: EffectNode[]) {
  let remaining = 4096;
  function spend(n: number) {
    remaining -= n;
    if (remaining < 0) throw Error("EFFECT_LIMIT");
  }
  function visit(list: EffectNode[], weight: number) {
    spend(list.length * weight);
    for (const n of list) {
      switch (n.kind) {
        case "repeat":
        case "for_each": {
          const copies = weight * (n.kind === "repeat" ? n.count : 60);
          spend(copies); // A sequence is materialized even for an empty body.
          visit(n.nodes, copies);
          break;
        }
        case "conditional":
          visit(n.then, weight);
          visit(n.otherwise ?? [], weight);
          break;
        case "choose_one":
        case "choose_order":
          spend(n.branches.length * weight);
          for (const branch of n.branches) visit(branch, weight);
          break;
        case "random_branch":
          spend(2 * weight);
          visit(n.heads, weight);
          visit(n.tails, weight);
          break;
        case "coins":
          spend(2 * n.count * weight); // Include a possible second round.
          break;
        default:
          if ("nodes" in n) visit(n.nodes, weight);
      }
    }
  }
  visit(nodes, 1);
}
