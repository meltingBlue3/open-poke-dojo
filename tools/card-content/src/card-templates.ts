import { buildPackage, canonicalBytes, effectNode, packageBodySchema } from "@open-poke-dojo/cards";
import type {
  CardDefinition,
  AttackSlotDefinition,
  AbilitySlotDefinition,
  EffectNode,
  StaticModifierSpec,
  ValueExpr,
  ScriptParams,
  ScriptRef,
} from "@open-poke-dojo/engine";
import { compact } from "./card-expr-builders.js";
import { sha256 } from "./hash.js";

type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Trainer = Extract<CardDefinition, { category: "trainer" }>;
type Energy = Extract<CardDefinition, { category: "energy" }>;
type Identity = { gameplayId: string; definitionId: string };
type IdentityKeys = keyof Identity | "category";
type PokemonDefaults = Pick<Pokemon, "weakness" | "resistance" | "attacks" | "abilities">;
export type PokemonCardSpec = Omit<Pokemon, IdentityKeys | "basic" | keyof PokemonDefaults> &
  Identity &
  Partial<PokemonDefaults>;
export type TrainerCardSpec = Omit<Trainer, IdentityKeys | "requires" | "effect"> &
  Identity &
  Partial<Pick<Trainer, "requires" | "effect">>;
export type EnergyCardSpec = Omit<Energy, IdentityKeys> & Identity;
export type StaticTrainerSpec = Omit<TrainerCardSpec, "subtype" | "staticModifiers"> & {
  staticModifiers: StaticModifierSpec[];
};
export type FixedDamageAttackSpec = Omit<AttackSlotDefinition, "damageExpr">;
export type ScalingDamageAttackSpec = Omit<AttackSlotDefinition, "damageExpr"> & {
  damageExpr: ValueExpr;
};
type AbilitySpec = Omit<AbilitySlotDefinition, "id"> & { id: string };
export type StaticAuraAbilitySpec = AbilitySpec & { staticModifiers: StaticModifierSpec[] };
export type ActivatedAbilitySpec = AbilitySpec &
  Required<Pick<AbilitySlotDefinition, "activation" | "quota">>;
export type BehaviorAbilitySpec = AbilitySpec & { behavior: ScriptRef };

// Use the canonical definition schema from the public body schema. The compiler is
// the public boundary for context-sensitive validation (including checkEffectWork,
// cost placement, activation rules and slot identity); do not duplicate those checks.
const definition = packageBodySchema.shape.revisions.element.shape.definition;
function validatedCard(input: unknown): CardDefinition {
  const card = compact(definition.parse(input));
  const { gameplayId, definitionId } = card;
  buildPackage(
    {
      version: "template-validation",
      prints: [{ printId: "cn:1", gameplayId }],
      revisions: [{ definition: card }],
      formats: [
        {
          id: "standard",
          name: "Validation",
          playablePrintIds: ["cn:1"],
          effectiveDefinitions: [{ gameplayId, definitionId }],
          unresolvedCombinations: [],
        },
      ],
      presets: [],
    },
    sha256,
  );
  return card;
}
export function definePokemonCard(spec: PokemonCardSpec): Pokemon {
  return validatedCard({
    ...spec,
    category: "pokemon",
    basic: (spec.stage ?? "basic") === "basic",
    weakness: spec.weakness ?? null,
    resistance: spec.resistance ?? null,
    attacks: spec.attacks === undefined ? [] : spec.attacks,
    abilities: spec.abilities === undefined ? [] : spec.abilities,
  }) as Pokemon;
}
export function defineTrainerCard(spec: TrainerCardSpec): Trainer {
  return validatedCard({
    ...spec,
    category: "trainer",
    requires: spec.requires === undefined ? "none" : spec.requires,
    effect: spec.effect === undefined ? [] : spec.effect,
  }) as Trainer;
}
export function staticStadiumCard(spec: StaticTrainerSpec): Trainer {
  requireModifiers(spec.staticModifiers);
  return defineTrainerCard({ ...spec, subtype: "stadium" });
}
export function staticToolCard(spec: StaticTrainerSpec): Trainer {
  requireModifiers(spec.staticModifiers);
  return defineTrainerCard({ ...spec, subtype: "pokemon_tool" });
}
export function defineEnergyCard(spec: EnergyCardSpec): Energy {
  return validatedCard({ ...spec, category: "energy" }) as Energy;
}

// A neutral schema-validation host is never emitted as a card or inserted in a deck.
// This allows immediate slot validation using the same rules as a full definition.
const validationHost = {
  gameplayId: "template-slot",
  definitionId: "template-slot.v1",
  name: "Template slot",
  hp: 100,
  attribute: 1,
  retreat: 0,
} as const;
function attackSlot(spec: AttackSlotDefinition): AttackSlotDefinition {
  return definePokemonCard({ ...validationHost, attacks: [spec] }).attacks[0]!;
}
function abilitySlot(spec: AbilitySpec): AbilitySlotDefinition {
  // The ID is branded only after the shared definition schema checks its syntax.
  return definePokemonCard({ ...validationHost, abilities: [spec as AbilitySlotDefinition] })
    .abilities[0]!;
}
export function fixedDamageAttack(spec: FixedDamageAttackSpec): AttackSlotDefinition {
  return attackSlot(spec);
}
export function scalingDamageAttack(spec: ScalingDamageAttackSpec): AttackSlotDefinition {
  if (spec.damageExpr === undefined) throw Error("damageExpr is required");
  return attackSlot(spec);
}
function requireModifiers(modifiers: StaticModifierSpec[]) {
  if (modifiers === undefined) throw Error("staticModifiers is required");
}
export function staticAuraAbility(spec: StaticAuraAbilitySpec): AbilitySlotDefinition {
  requireModifiers(spec.staticModifiers);
  return abilitySlot(spec);
}
export function activatedAbility(spec: ActivatedAbilitySpec): AbilitySlotDefinition {
  if (spec.activation === undefined || spec.quota === undefined)
    throw Error("activation and quota are required");
  return abilitySlot(spec);
}
export function behaviorAbility(spec: BehaviorAbilitySpec): AbilitySlotDefinition {
  if (spec.behavior === undefined) throw Error("behavior is required");
  const { behavior, ...slot } = spec;
  return abilitySlot({ ...slot, script: behavior });
}
export function behaviorEffect(id: string, params?: ScriptParams): EffectNode {
  const effect = compact(
    effectNode.parse({ kind: "behavior", id, ...(params === undefined ? {} : { params }) }),
  );
  // In-memory behavior params allow finite numbers; release JSON uses safe integers.
  canonicalBytes(effect);
  return effect;
}
