import { z } from "zod";
import { type AbilitySlotDefinition, type AttackSlotDefinition } from "@open-poke-dojo/engine";
import {
  identifier,
  scriptRef,
  refine,
  name,
  count,
  natural,
  energy,
  flag,
  side,
  tag,
  valueExpr,
  cardPredicate,
  staticModifiers,
} from "./schema-primitives.js";
import { effects } from "./schema-effects.js";
const powerKind = z.enum(["vstar", "gx"]).optional();
export const ability = refine(
  z.strictObject({
    id: identifier,
    name,
    powerKind,
    script: scriptRef.optional(),
    staticModifiers,
    knockoutCounters: count.optional(),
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
  }),
  [
    (x) => !x.activation || (!x.script && !x.staticModifiers),
    "INVALID_RULE: conflicting activation",
  ],
  [
    (x) =>
      x.script !== undefined ||
      x.staticModifiers !== undefined ||
      x.knockoutCounters !== undefined ||
      x.activation !== undefined,
    "missing ability behavior",
  ],
) as unknown as z.ZodType<AbilitySlotDefinition>;
const damage = count.multipleOf(10);
const recipients = count.max(9).optional();
const traits = tag.array().min(1).optional();
const targets = z.union([
  z.strictObject({
    zone: z.enum(["any_opponent", "opponent_bench"]),
    count: recipients,
    predicate: cardPredicate.optional(),
  }),
  z
    .strictObject({
      benchDamage: damage,
      all: flag,
      count: recipients,
      traits,
      predicate: cardPredicate.optional(),
    })
    .refine((x) => !(x.all && x.count), "Choose all or a target count"),
  z.strictObject({
    predicate: cardPredicate.optional(),
    extraEnergy: z.strictObject({
      cost: energy.array().min(1),
      damage,
      targetCount: recipients,
      traits,
    }),
  }),
]);
const alternateCost = z.discriminatedUnion("when", [
  z.strictObject({ when: z.literal("moved_to_active_this_turn"), cost: energy.array() }),
  z.strictObject({ when: z.literal("opponent_trait"), trait: tag, cost: energy.array().min(1) }),
]);
export const attack: z.ZodType<AttackSlotDefinition> = refine(
  z.strictObject({
    id: identifier,
    name,
    cost: energy.array(),
    damage: natural,
    powerKind,
    script: scriptRef.optional(),
    alternateCost: alternateCost.optional(),
    requirements: z
      .strictObject({
        minLostZone: count.max(60).optional(),
        supporter: identifier.optional(),
        bench: flag,
        firstTurn: flag,
      })
      .optional(),
    copy: z
      .union([
        z.strictObject({ from: z.literal("opponent") }),
        z
          .strictObject({
            from: z.literal("bench"),
            trait: tag.optional(),
            predicate: cardPredicate.optional(),
          })
          .refine(
            ({ trait, predicate }) => trait !== undefined || predicate !== undefined,
            "Bench copy requires a trait or predicate",
          ),
      ])
      .optional(),
    targets: targets.optional(),
    recoil: z.strictObject({ user: damage.optional(), bench: damage.optional() }).optional(),
    ignore: z.strictObject({ weakness: flag, resistance: flag, defenderEffects: flag }).optional(),
    prizeBonus: z.strictObject({ count: count.max(6), where: cardPredicate.optional() }).optional(),
    damageExpr: valueExpr.optional(),
    coin: z
      .union([
        z.literal("fail_on_tails"),
        z.strictObject({
          count: z.union([count, valueExpr, z.literal("until_tails")]),
          per: damage,
        }),
      ])
      .optional(),
    preDamageSwitch: side.optional(),
    preDamageEffect: effects().optional(),
    preDamageCount: z
      .strictObject({ step: natural, per: damage, removeAfter: z.literal("lost_zone").optional() })
      .optional(),
    a5Effect: effects().optional(),
    extraEnergyEffect: z
      .strictObject({ cost: energy.array().min(1), effect: effects(1), replace: flag })
      .optional(),
  }),
  [
    (move) => [move.preDamageEffect, move.preDamageSwitch, move.coin].filter(Boolean).length <= 1,
    "Choose one pre-damage continuation",
  ],
  [
    (move) => !(typeof move.coin === "object" && move.damageExpr),
    "Conflicting coin damage formula",
  ],
  [
    (move) => {
      if (!move.preDamageCount) return true;
      const step = move.preDamageEffect?.[move.preDamageCount.step];
      if (move.damageExpr || (move.preDamageCount.removeAfter && step?.kind !== "behavior"))
        return false;
      return (
        step?.kind === "behavior" ||
        (step?.kind === "discard_attached_energy" && "attribute" in step)
      );
    },
    "Pre-damage count must refer to an Energy discard or registered behavior step",
  ],
) as z.ZodType<AttackSlotDefinition>;
