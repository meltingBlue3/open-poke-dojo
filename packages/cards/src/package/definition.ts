import { z } from "zod";
import {
  STADIUM_RULES,
  costFree,
  CONDITION_KINDS,
  POKEMON_STAGES,
  TRAINER_REQUIREMENTS,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import {
  identifier,
  name,
  count,
  natural,
  energy,
  flag,
  tag,
  staticModifiers,
} from "./schema-primitives.js";
import { effects } from "./schema-effects.js";
import { ability, attack } from "./schema-slots.js";
export { identifier, cardPredicate, valueExpr, staticModifier } from "./schema-primitives.js";
export { effectNode, checkEffectWork } from "./schema-effects.js";
const units = energy.array().min(1).array().min(1);
const base = {
  staticModifiers,
  gameplayId: identifier,
  definitionId: identifier,
  discardRecovery: z.strictObject({ discardCost: count.max(60), excludeSameName: flag }).optional(),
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
      onHandAttach: z
        .strictObject({
          hostAttribute: energy.optional(),
          effect: effects(1).refine((nodes) => nodes.every(costFree)),
        })
        .optional(),
      onActiveAttackDamageAttribute: energy.optional(),
    })
    .refine((profile) => !(profile.text === "capture" && profile.onHandAttach))
    .optional(),
  asAttachment: z.enum(["special_energy", "pokemon_tool"]).optional(),
  hostName: name.optional(),
  prizeDelta: z.number().int().safe().optional(),
  festivalGrounds: flag,
  supporterKey: identifier.optional(),
  setup: z.enum(["second", "active", "ban", "optional"]).optional(),
  prizeEffect: z.enum(["bonus", "coin", "dream"]).optional(),
  survivalTool: flag,
  onActiveAttackDamage: effects(1).optional(),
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
  preserveOnEvolution: z.enum(CONDITION_KINDS).array().optional(),
  grant: ability.optional(),
  grantedAttacks: attack.array().optional(),
  discardAtTurnEnd: flag,
  stadiumRule: z.enum(STADIUM_RULES).optional(),
  candy: flag,
};
const pokemon = z.strictObject({
  ...base,
  category: z.literal("pokemon"),
  basic: z.boolean(),
  hp: count,
  attribute: energy,
  retreat: natural,
  stage: z.enum(POKEMON_STAGES).optional(),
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
export const definition = z
  .discriminatedUnion("category", [
    pokemon,
    z.strictObject({
      ...base,
      category: z.literal("trainer"),
      asPokemon: pokemon.optional(),
      subtype: z.enum(["item", "supporter", "pokemon_tool", "stadium"]),
      requires: z.enum(TRAINER_REQUIREMENTS),
      immuneToHandTrainerEffects: flag,
      pairPlayCount: z.literal(2).optional(),
      firstTurnOnly: flag,
      maxOpponentPrizes: count.max(6).optional(),
      requiresMoreRemainingPrizes: flag,
      minLostZone: count.max(60).optional(),
      effect: effects(),
    }),
    z.strictObject({
      ...base,
      category: z.literal("energy"),
      basic: z.boolean(),
      provides: energy.array().min(1).optional(),
    }),
  ])
  .refine(
    (card) =>
      !card.onActiveAttackDamage ||
      (card.category === "trainer" && card.subtype === "pokemon_tool") ||
      card.asAttachment === "pokemon_tool" ||
      (card.category === "energy" &&
        !card.basic &&
        card.energyProfile?.onActiveAttackDamageAttribute !== undefined),
    "Attack damage response requires a Pokemon Tool or matching special Energy",
  )
  .refine(
    (card) =>
      card.energyProfile?.onActiveAttackDamageAttribute === undefined ||
      (card.category === "energy" && !card.basic && !!card.onActiveAttackDamage?.length),
    "Energy damage response requires special Energy and effects",
  ) as unknown as z.ZodType<CardDefinition>;
