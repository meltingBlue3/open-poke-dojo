import { z } from "zod";
import {
  ABILITY_RULES,
  ABILITY_MECHANICS,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
} from "@open-poke-dojo/engine";
import {
  identifier,
  name,
  count,
  natural,
  energy,
  flag,
  side,
  tag,
  valueExpr,
  staticModifiers,
} from "./schema-primitives.js";
import { effects } from "./schema-effects.js";
const powerKind = z.enum(["vstar", "gx"]).optional();
export const ability = z
  .strictObject({
    id: identifier,
    name,
    powerKind,
    behavior: identifier.optional(),
    staticModifiers,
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
        effect: effects(1),
      })
      .optional(),
    quota: z
      .union([z.enum(["entity", "unlimited"]), z.strictObject({ group: identifier })])
      .optional(),
    rule: z.enum(ABILITY_RULES).optional(),
    mechanic: z.enum(ABILITY_MECHANICS).optional(),
  })
  .refine(
    (x) => !x.activation || (!x.behavior && !x.staticModifiers),
    "INVALID_RULE: conflicting activation",
  )
  .refine(
    (x) =>
      x.behavior !== undefined ||
      x.staticModifiers !== undefined ||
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
  ) as unknown as z.ZodType<AbilitySlotDefinition>;
export const attack = z
  .strictObject({
    prizeOrEnergyDamage: z
      .strictObject({
        kind: z.enum(["reveal_prize", "discard_hand_energy", "lost_board_energy"]),
        attribute: energy,
        per: count.multipleOf(10),
      })
      .optional(),
    altCostIfOpponentTrait: z.strictObject({ trait: tag, cost: energy.array().min(1) }).optional(),
    alternateCost: z
      .strictObject({
        when: z.literal("moved_to_active_this_turn"),
        cost: energy.array(),
      })
      .optional(),
    coinDamage: z
      .strictObject({ count: z.union([count, valueExpr]), per: count.multipleOf(10) })
      .optional(),
    coinDamageUntilTails: z.strictObject({ per: count.multipleOf(10) }).optional(),
    ignoreResistance: flag,
    copyOpponentAttack: flag,
    copyOwnBenchAttack: tag.optional(),
    minLostZone: count.max(60).optional(),
    id: identifier,
    name,
    powerKind,
    damage: natural,
    damageExpr: valueExpr.optional(),
    cost: energy.array(),
    a5Effect: effects().optional(),
    preDamageEffect: effects().optional(),
    preDamageCount: z.strictObject({ step: natural, per: count.multipleOf(10) }).optional(),
    extraEnergyEffect: z
      .strictObject({ cost: energy.array().min(1), effect: effects(1), replace: flag })
      .optional(),
    requiresSupporter: identifier.optional(),
    benchDamage: count.multipleOf(10).optional(),
    benchDamageAll: flag,
    extraEnergyBenchDamage: z
      .strictObject({
        cost: energy.array().min(1),
        damage: count.multipleOf(10),
        targetCount: count.max(9).optional(),
        traits: tag.array().min(1).optional(),
      })
      .optional(),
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
    (move) => !(move.altCostIfOpponentTrait && move.alternateCost),
    "Choose one alternate attack cost",
  )
  .refine(
    (move) =>
      !(move.coinDamageUntilTails || move.coinDamage) ||
      !(
        move.prizeOrEnergyDamage ||
        move.damageExpr ||
        move.damageBonus ||
        move.preDamageCount ||
        move.preDamageEffect ||
        move.preDamageSwitch ||
        move.discardTopDamage ||
        move.rpsDamage ||
        move.failOnTails
      ),
    "Conflicting coin damage formula",
  )
  .refine(
    (move) => !(move.coinDamage && move.coinDamageUntilTails),
    "Choose one coin damage formula",
  )
  .refine(
    (move) => !(move.copyOpponentAttack && move.copyOwnBenchAttack),
    "Choose one borrowing scope",
  )
  .refine(
    (move) =>
      [move.benchDamage, move.damageTarget, move.extraEnergyBenchDamage].filter(Boolean).length <=
        1 &&
      (!move.targetCount || !!(move.damageTarget || move.benchDamage)) &&
      (!move.benchDamageTraits || !!move.benchDamage) &&
      (!move.benchDamageAll || (!!move.benchDamage && !move.targetCount)) &&
      !(move.extraPrizeOnTraitKnockout && move.extraPrizeOnBasicKnockout),
    "Choose one damage targeting mode",
  )
  .refine(
    (move) =>
      !move.prizeOrEnergyDamage ||
      !(
        move.damageTarget ||
        move.benchDamage ||
        move.extraEnergyBenchDamage ||
        move.rpsDamage ||
        move.damageExpr ||
        move.damageBonus ||
        move.discardTopDamage ||
        move.preDamageEffect ||
        move.preDamageSwitch ||
        move.failOnTails
      ),
    "Conflicting resource calculation",
  )
  .refine(
    (move) =>
      !move.preDamageCount ||
      ((move.preDamageEffect?.[move.preDamageCount.step]?.kind === "discard_attached_energy" ||
        move.preDamageEffect?.[move.preDamageCount.step]?.kind === "behavior") &&
        !move.damageExpr &&
        !move.damageBonus &&
        !move.discardTopDamage),
    "Pre-damage count must refer to an Energy discard or registered behavior step",
  )
  .refine(
    (move) =>
      !move.discardTopDamage ||
      (!move.damageExpr && !move.damageBonus && !move.rpsDamage && !move.damage),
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
  ) as unknown as z.ZodType<AttackSlotDefinition>;
