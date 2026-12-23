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
  "tag_team",
  "EX",
  "radiant",
  "ace_spec",
  "prism_star",
  "future",
  "ancient",
  "rapid_strike",
  "single_strike",
  "fusion_strike",
  "tera",
  "ultra_beast",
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
    "cannot_attach_special_energy",
    "cannot_play_item",
    "extra_prize",
    "attack_damage_prize",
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
    "until_match_end",
  ]),
  value: z.number().int().safe(),
  nextTurnOf: z.enum(["A", "B"]).optional(),
  filter: z
    .strictObject({
      basic: flag,
      ruleBox: flag,
      requireTrait: tag.optional(),
      opponentActiveOnly: flag,
      excludeTrait: tag.optional(),
      excludeSlotId: identifier.optional(),
      attackSlotId: identifier.optional(),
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
const filter = z.enum([
  ...searchBuckets,
  "pokemon",
  "tag_team",
  "ultra_beast",
  "fire_energy",
  "distinct_pokemon_types",
  "trainer",
  "basic_energy",
  "gx_pokemon",
  "basic_pokemon",
  "no_rule_pokemon",
]);
const node: z.ZodType<EffectNode> = z.lazy(() => {
  const schema = z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.enum([
        "force_tails",
        "discard_energy",
        "discard_prize_attach_energy",
        "discard_all_self_energy",
        "reset_prizes",
        "restore_prizes",
        "transfer_energy",
        "return_opponent",
        "designate",
        "trainer_lock",
        "hand_play_lock",
        "trainer_hand_lock",
        "heal_team",
        "delayed_knockout",
        "return_source_with_attachments",
        "gx_survival",
        "clear_poison",
        "clear_conditions",
        "return_bench",
        "extra_turn",
        "heal_all",
        "shuffle_deck",
        "discard_hand",
        "discard_source",
        "lock_attack",
        "shuffle_source",
        "shuffle_opponent_hand_card",
        "bench_opponent_hand_basics",
        "inspect_discard_opponent_supporters",
        "knock_out_source",
        "knock_out_opponent",
        "swap_hand_deck_top",
      ]),
    }),
    z.strictObject({ kind: z.literal("return_pokemon"), excludeVAndGX: flag }),
    z.strictObject({ kind: z.literal("move_basic_energy"), attribute: energy.optional() }),
    z.strictObject({ kind: z.literal("heal_bench"), count: count.max(8) }),
    z.strictObject({ kind: z.literal("prize_swap"), i: natural.max(5), j: natural.max(5) }),
    z.strictObject({ kind: z.literal("exchange_prize"), filter: z.literal("basic_pokemon") }),
    z.strictObject({ kind: z.literal("discard_energy_units"), count: count.max(60) }),
    z.strictObject({
      kind: z.literal("discard_opponent_energy"),
      count: z.union([count.max(60), z.literal("all")]).optional(),
      specialOnly: flag,
    }),
    z.strictObject({ kind: z.literal("discard_top"), side, count: count.max(60) }),
    z.strictObject({
      kind: z.literal("attach_effect_energy"),
      zone: z.enum(["hand", "discard"]),
      max: count.max(60),
      min: natural.max(60).optional(),
      attribute: energy.optional(),
      target: z.enum(["source", "bench", "board", "iteration"]),
      hostAttribute: energy.optional(),
      sameHost: flag,
      anyEnergy: flag,
      optional: flag,
    }),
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
    z.strictObject({
      kind: z.literal("dependent"),
      step: natural,
      nodes: z.array(node),
      useSelectedTarget: flag,
    }),
    z.strictObject({
      kind: z.literal("additional_discard"),
      count: count.max(60),
      requires: z.enum(["deck", "damaged_active"]).optional(),
      unpaid: z.array(node).min(1),
      paid: z.array(node).min(1),
    }),
    z.strictObject({
      kind: z.literal("return_hand_card"),
      count: count.max(60),
      filter: z.literal("pokemon"),
    }),
    z.strictObject({
      kind: z.enum(["pay_discard_cost", "pay_lost_zone_cost"]),
      filter: z.enum(["energy", "fire_energy", "item"]).optional(),
      count,
    }),
    z.strictObject({
      kind: z.enum([
        "reveal_shuffle",
        "place_counter",
        "discard_hand_cards",
        "shuffle_opponent_hand_cards",
      ]),
      count,
    }),
    z.strictObject({
      kind: z.literal("remove_field_card"),
      max: count.max(2).optional(),
      targets: z
        .enum(["pokemon_tool", "stadium"])
        .array()
        .min(1)
        .max(2)
        .refine((xs) => new Set(xs).size === xs.length),
      destination: z.enum(["discard", "lost_zone"]),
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
        z.strictObject({ untilOwnTrait: tag }),
        z.strictObject({ whenRemaining: natural.max(6), then: count, otherwise: count }),
      ]),
    }),
    z.strictObject({
      kind: z.literal("look_top"),
      count,
      pickCount: count.optional(),
      filter: z.enum(["supporter", "item", "trainer"]).optional(),
      remainderDestination: z.enum(["bottom", "deck_shuffle", "lost_zone", "discard"]).optional(),
    }),
    z.strictObject({
      kind: z.literal("attach_deck_energy"),
      max: count.max(60),
      attribute: energy.optional(),
      namePrefix: name.optional(),
      distinctAttributes: flag,
      lookTop: count.max(60).optional(),
      toSource: flag,
      specialOnly: flag,
      anyEnergy: flag,
      sameHost: flag,
      distinctTargets: flag,
      hostTrait: tag.optional(),
      energyName: name.optional(),
    }),
    z.strictObject({ kind: z.literal("evolve_bench"), max: count }),
    z.strictObject({ kind: z.literal("evolve_from_deck"), trait: tag }),
    z.strictObject({
      kind: z.literal("search_deck"),
      secondPlayersFirstTurnMax: count.max(3).optional(),
      upTo: flag,
      namePrefix: name.optional(),
      max: count.optional(),
      filter: z
        .union([filter, z.enum(["bench_basic", "bench_named", "basic_pokemon_or_energy"])])
        .optional(),
      name: name.optional(),
      attribute: energy.optional(),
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
    z.strictObject({
      kind: z.literal("bench_from_discard"),
      name: name.optional(),
      side: side.optional(),
      max: count,
      attribute: energy.optional(),
      noRuleBox: flag,
      allowEvolution: flag,
      traits: tag.array().min(1).optional(),
      exact: flag,
      onPlaced: node.array().min(1).optional(),
    }),
    z.strictObject({
      kind: z.literal("recover_discard"),
      excludeSourceName: flag,
      excludePaidCards: flag,
      exact: flag,
      filters: filter.array().min(1).optional(),
      buckets: z
        .strictObject({
          filter: z.enum(["pokemon", "basic_energy", "trainer"]),
          max: count.max(60),
        })
        .array()
        .min(1)
        .max(3)
        .refine((xs) => new Set(xs.map((b) => b.filter)).size === xs.length)
        .optional(),
      destination: z.enum(["hand", "deck", "deck_top"]),
      max: count.optional(),
    }),
    z.strictObject({
      kind: z.literal("switch_active"),
      side,
      target: z.enum(["active", "bench"]),
      chooser: side.optional(),
      benchTraits: tag.array().min(1).optional(),
      basicOnly: flag,
      healOutgoing: count.multipleOf(10).optional(),
    }),
    z.strictObject({ kind: z.literal("discard_bench_to"), side, remaining: natural.max(8) }),
    z.strictObject({ kind: z.literal("move_counters"), max: count }),
    z.strictObject({ kind: z.literal("move_counters_from_each"), max: count }),
    z.strictObject({
      kind: z.literal("allocate_damage_counters"),
      zone: z.enum(["bench", "board"]).optional(),
      total: count,
      perTarget: count.optional(),
      fixedPerTarget: flag,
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
    if (n.kind === "bench_from_discard" && n.onPlaced) {
      const follow = n.onPlaced[0];
      return (
        n.max <= 2 &&
        n.exact === true &&
        (n.side ?? "self") === "self" &&
        n.onPlaced.length === 1 &&
        follow?.kind === "attach_effect_energy" &&
        follow.target === "iteration" &&
        follow.zone === "discard" &&
        follow.max <= 2 &&
        !follow.optional &&
        follow.min === undefined
      );
    }
    if (n.kind === "attach_effect_energy")
      return (
        (!n.sameHost || (n.target === "board" && !n.anyEnergy && n.attribute !== undefined)) &&
        (n.min === undefined || n.min <= n.max) &&
        (!n.anyEnergy || (n.zone === "discard" && n.attribute === undefined))
      );
    if (n.kind === "allocate_damage_counters" && n.fixedPerTarget)
      return !!n.perTarget && n.total % n.perTarget === 0;
    if (
      n.kind === "modifier" &&
      (n.modifier.duration === "until_match_end" || n.modifier.kind === "attack_damage_prize")
    )
      return (
        n.side === "self" &&
        n.modifier.scope === "seat" &&
        n.modifier.duration === "until_match_end" &&
        (n.modifier.kind === "damage_out" || n.modifier.kind === "attack_damage_prize") &&
        n.modifier.filter?.opponentActiveOnly === true &&
        n.modifier.value > 0
      );
    if (n.kind === "look_top") return (n.pickCount ?? 1) <= n.count;
    if (n.kind === "switch_active" && n.benchTraits && n.target !== "bench") return false;
    if (n.kind === "switch_active" && (n.basicOnly || n.healOutgoing))
      return n.side === "self" && n.target === "active";
    if (n.kind === "recover_discard")
      return n.buckets ? !n.filters && !n.max : !!n.filters && !!n.max;
    if (n.kind === "attach_deck_energy")
      return (
        (!n.lookTop || n.max <= n.lookTop) &&
        (!n.toSource || (!!n.lookTop && !n.distinctTargets && !n.hostTrait && !n.namePrefix)) &&
        (!n.distinctAttributes || n.attribute === undefined) &&
        !(n.specialOnly && n.anyEnergy) &&
        !(n.sameHost && n.distinctTargets) &&
        (!(n.specialOnly || n.anyEnergy) || (!n.distinctAttributes && n.attribute === undefined)) &&
        (!n.distinctTargets || !!n.energyName) &&
        (!n.energyName || !!(n.specialOnly || n.anyEnergy))
      );
    if (n.kind !== "search_deck") return true;
    if (n.secondPlayersFirstTurnMax !== undefined && (n.filter !== "basic_energy" || n.max !== 1))
      return false;
    if (n.namePrefix && n.filter !== "pokemon") return false;
    if ((n.filter === "bench_named") !== (n.name !== undefined)) return false;
    if ((n.filter === "basic_pokemon_or_energy") !== (n.attribute !== undefined)) return false;
    if (n.noRuleBox !== undefined && n.filter !== "bench_basic") return false;
    if (n.buckets) return n.max === undefined && n.filter === undefined && n.maxHp === undefined;
    return (
      n.max !== undefined &&
      (n.maxHp === undefined || n.filter === "bench_basic" || n.filter === "pokemon")
    );
  }, "Invalid search limits");
}) as unknown as z.ZodType<EffectNode>;
const powerKind = z.enum(["vstar", "gx"]).optional();
const ability = z
  .strictObject({
    id: identifier,
    name,
    powerKind,
    knockoutCounters: count.optional(),
    removeWeaknessForAttribute: energy.optional(),
    damageAura: z.strictObject({ attribute: energy, amount: count.multipleOf(10) }).optional(),
    damageReduction: z
      .union([
        z.strictObject({ trait: tag, amount: count.multipleOf(10), nonStacking: flag }),
        z.strictObject({ selfOnly: z.literal(true), amount: count.multipleOf(10) }),
      ])
      .optional(),
    weaknessOverride: z
      .strictObject({ targetAttribute: energy, attribute: energy, factor: count })
      .optional(),
    reduceColorlessByOpponentPrizes: identifier.optional(),
    reduceColorlessByOpponentV: flag,
    waiveAttackCost: z.strictObject({ minLostZone: count.max(60) }).optional(),
    activation: z
      .strictObject({
        trigger: z.enum(["manual", "hand_to_bench", "hand_evolution"]),
        position: z.enum(["active", "bench"]).optional(),
        requiresEnergy: energy.optional(),
        afterOpponentKnockout: flag,
        endTurn: flag,
        effect: node.array().min(1),
      })
      .optional(),
    quota: z
      .union([z.enum(["entity", "unlimited"]), z.strictObject({ group: identifier })])
      .optional(),
    rule: z
      .enum([
        "block_items_and_tools",
        "protect_bench_damage",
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
        "perfection",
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
      x.removeWeaknessForAttribute !== undefined ||
      x.damageReduction !== undefined ||
      x.damageAura !== undefined ||
      x.activation !== undefined ||
      x.rule !== undefined ||
      x.mechanic !== undefined ||
      x.weaknessOverride !== undefined ||
      x.waiveAttackCost !== undefined ||
      x.reduceColorlessByOpponentPrizes !== undefined ||
      x.reduceColorlessByOpponentV === true,
    "missing ability behavior",
  );
const attack = z
  .strictObject({
    prizeOrEnergyDamage: z
      .strictObject({
        kind: z.enum(["reveal_prize", "discard_hand_energy", "lost_board_energy"]),
        attribute: energy,
        per: count.multipleOf(10),
      })
      .optional(),
    altCostIfOpponentTrait: z.strictObject({ trait: tag, cost: energy.array().min(1) }).optional(),
    ignoreResistance: flag,
    copyOpponentAttack: flag,
    copyOwnBenchAttack: tag.optional(),
    minLostZone: count.max(60).optional(),
    id: identifier,
    name,
    powerKind,
    damage: natural,
    cost: energy.array(),
    a5Effect: node.array().optional(),
    preDamageEffect: node.array().optional(),
    extraEnergyEffect: z
      .strictObject({ cost: energy.array().min(1), effect: node.array().min(1), replace: flag })
      .optional(),
    requiresSupporter: identifier.optional(),
    benchDamage: count.multipleOf(10).optional(),
    benchDamageTraits: tag.array().min(1).optional(),
    damageTarget: z.enum(["any_opponent", "opponent_bench"]).optional(),
    targetCount: count.max(9).optional(),
    selfBenchDamage: count.multipleOf(10).optional(),
    selfDamage: count.multipleOf(10).optional(),
    extraPrizeOnBasicKnockout: count.max(6).optional(),
    extraPrizeOnKnockout: count.max(6).optional(),
    extraPrizeOnTraitKnockout: z
      .strictObject({ traits: tag.array().min(1), count: count.max(6) })
      .optional(),
    discardTopDamage: z
      .strictObject({ count: count.max(60), perEnergy: count.multipleOf(10) })
      .optional(),
    ignoreWeakness: flag,
    ignoreDefenderEffects: flag,
    damageBonus: z
      .union([
        z.strictObject({
          kind: z.enum([
            "self_counters",
            "both_benches",
            "opponent_bench",
            "opponent_energy",
            "both_active_energy",
            "opponent_taken_prizes",
          ]),
          per: count,
        }),
        z.strictObject({ kind: z.literal("extra_energy"), units: count, damage: count }),
        z.strictObject({ kind: z.literal("opponent_hand_trainers"), per: count.multipleOf(10) }),
        z.strictObject({
          kind: z.enum(["self_energy", "own_board_energy"]),
          attribute: energy,
          per: count.multipleOf(10),
        }),
        z.strictObject({
          kind: z.literal("opponent_trait"),
          trait: tag,
          damage: count.multipleOf(10),
        }),
        z.strictObject({ kind: z.literal("own_stadium"), damage: count.multipleOf(10) }),
        z.strictObject({ kind: z.literal("own_attached_named"), name, per: count.multipleOf(10) }),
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
  .refine(
    (move) => !(move.copyOpponentAttack && move.copyOwnBenchAttack),
    "Choose one borrowing scope",
  )
  .refine(
    (move) =>
      !(move.benchDamage && move.damageTarget) &&
      (!move.targetCount || !!move.damageTarget) &&
      (!move.benchDamageTraits || !!move.benchDamage) &&
      !(move.extraPrizeOnTraitKnockout && move.extraPrizeOnBasicKnockout),
    "Choose one damage targeting mode",
  )
  .refine(
    (move) =>
      !move.prizeOrEnergyDamage ||
      !(
        move.damageTarget ||
        move.benchDamage ||
        move.rpsDamage ||
        move.damageBonus ||
        move.discardTopDamage ||
        move.preDamageEffect ||
        move.preDamageSwitch ||
        move.failOnTails
      ),
    "Conflicting resource calculation",
  )
  .refine(
    (move) => !move.discardTopDamage || (!move.damageBonus && !move.rpsDamage && !move.damage),
    "Conflicting damage formula",
  )
  .refine(
    (move) =>
      !(move.preDamageEffect && (move.preDamageSwitch || move.rpsDamage || move.failOnTails)),
    "Choose one pre-damage continuation",
  )
  .refine(
    (move) =>
      !(
        move.extraPrizeOnKnockout &&
        (move.extraPrizeOnBasicKnockout || move.extraPrizeOnTraitKnockout)
      ),
    "Choose one bonus-prize scope",
  );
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
      text: z.enum(["jet", "recycle", "reversal", "turbo", "capture", "aurora", "gift"]).optional(),
      hostTrait: tag.optional(),
      protectAbilities: flag,
      hpBonusAttribute: energy.optional(),
      damageOutAttribute: energy.optional(),
      damageOutActiveOnly: flag,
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
  retreatWhileImmobilized: flag,
  hpBonus: z.number().int().safe().optional(),
  hpBonusBasicOnly: flag,
  damageOut: z.number().int().safe().optional(),
  damageToActiveV: count.optional(),
  damageToActiveTraits: z
    .strictObject({ traits: tag.array().min(1), amount: count.multipleOf(10) })
    .optional(),
  preserveOnEvolution: z
    .enum(["sleep", "poison", "burn", "confusion", "paralysis"])
    .array()
    .optional(),
  grant: ability.optional(),
  grantedAttacks: attack.array().optional(),
  discardAtTurnEnd: flag,
  stadiumRule: z
    .enum([
      "expand",
      "shrink",
      "suppress_energy",
      "suppress_tools",
      "knockouts_to_lost",
      "discard_replacing_stadium",
    ])
    .optional(),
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
  offRosterEvolution: z.literal(true).optional(),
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
      "deck_or_stadium",
      "either_hand",
      "bench",
      "opponent_bench",
      "either_bench",
      "none",
    ]),
    immuneToHandTrainerEffects: flag,
    pairPlayCount: z.literal(2).optional(),
    firstTurnOnly: flag,
    maxOpponentPrizes: count.max(6).optional(),
    requiresMoreRemainingPrizes: flag,
    minLostZone: count.max(60).optional(),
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
export function checkEffectWork(nodes: EffectNode[], singleItem = false) {
  let remaining = 4096;
  function spend(n: number) {
    remaining -= n;
    if (remaining < 0) throw Error("EFFECT_LIMIT");
  }
  function visit(list: EffectNode[], weight: number) {
    spend(list.length * weight);
    for (const n of list) {
      switch (n.kind) {
        case "exchange_prize":
          if (!singleItem || list !== nodes || n !== nodes.at(-1))
            throw Error("INVALID_RULE: exchange requires an in-use item");
          spend(6 * weight);
          break;
        case "look_top":
        case "discard_energy_units":
          spend(n.count * weight);
          break;
        case "attach_effect_energy":
          spend(n.max * weight);
          break;
        case "attach_deck_energy":
          spend((n.max + (n.lookTop ?? 0)) * weight);
          break;
        case "bench_from_discard":
          if (n.onPlaced) visit(n.onPlaced, weight * n.max);
          break;
        case "recover_discard":
          if (n.buckets) spend(n.buckets.reduce((sum, b) => sum + b.max, 0) * weight);
          break;
        case "move_counters_from_each":
          spend(60 * weight);
          break;
        case "repeat":
        case "for_each": {
          const copies = weight * (n.kind === "repeat" ? n.count : 60);
          spend(copies); // A sequence is materialized even for an empty body.
          visit(n.nodes, copies);
          break;
        }
        case "additional_discard":
          visit(n.unpaid, weight);
          visit(n.paid, weight);
          break;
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
