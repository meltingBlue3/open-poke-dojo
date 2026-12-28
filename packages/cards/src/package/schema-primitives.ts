import { z } from "zod";
import {
  RULE_TAGS,
  CONDITION_KINDS,
  MODIFIER_KINDS,
  MODIFIER_SCOPES,
  MODIFIER_DURATIONS,
  EFFECT_SIDES,
  DRAW_SIDES,
  CARD_FILTERS,
  CARD_CATEGORIES,
  POKEMON_STAGES,
  seats,
  ENERGY_ATTRIBUTE_BY_CODE,
  type EnergyAttributeCode,
  type CardPredicate,
  type ValueExpr,
  type ValueCondition,
  type StaticModifierSpec,
  type ScriptParams,
  type ScriptRef,
} from "@open-poke-dojo/engine";
import { boundedTree } from "./schema-budget.js";

type Check<T> = readonly [accept: (value: T) => boolean, message?: string];

// Zod 3 builds a context and a bound callback for every .refine() in a chain.
// Group synchronous predicates and only build paths for actual failures.
// Zod still parses every field, and a dirty row still runs every predicate.
export function refine<S extends z.ZodTypeAny, U extends z.output<S>>(
  base: S,
  rule: [(value: z.output<S>) => value is U],
): z.ZodEffects<S, U>;
export function refine<S extends z.ZodTypeAny>(
  base: S,
  ...rules: Check<z.output<S>>[]
): z.ZodEffects<S>;
export function refine<S extends z.ZodTypeAny>(
  base: S,
  ...rules: Check<z.output<S>>[]
): z.ZodEffects<S> {
  const schema = base.superRefine((value, ctx) => {
    for (const [accept, message] of rules)
      if (!accept(value)) ctx.addIssue({ code: "custom", message });
  });
  class Refined extends z.ZodEffects<S> {
    override _parse(input: z.ParseInput) {
      if (input.parent.common.async) return super._parse(input);
      const result = base._parseSync(input);
      if (result.status === "aborted") return result;
      let valid = true;
      for (const [accept, message] of rules) {
        if (accept(result.value)) continue;
        z.addIssueToContext(this._getOrReturnCtx(input), { code: "custom", message });
        valid = false;
      }
      return valid ? result : z.DIRTY(result.value);
    }
  }
  return new Refined(schema._def);
}

// JSON has no nominal IDs. Validate each field before crossing into the engine.
export const identifier = refine(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u), [
  (s) => !(s in Object.prototype),
]);
export const scriptIdentifier: z.ZodType<string> = identifier.refine(
  (id) => !id.startsWith("verify."),
);
export const scriptParams: z.ZodType<ScriptParams, z.ZodTypeDef, unknown> = z
  .custom<Record<string, unknown>>(
    (p) =>
      p !== null && typeof p === "object" && !Array.isArray(p) && Reflect.ownKeys(p).length <= 16,
  )
  .pipe(z.record(identifier, z.union([z.string().max(160), z.number().finite(), z.boolean()])));
export const scriptRef: z.ZodType<ScriptRef> = z.union([
  scriptIdentifier,
  z.strictObject({ id: scriptIdentifier, params: scriptParams.optional() }),
]) as z.ZodType<ScriptRef>;
export const name = z.string().min(1).max(160);
export const count = z.number().int().min(1).max(1000);
export const natural = z.number().int().min(0).max(10000);
export const energy = refine(count, [
  (n): n is EnergyAttributeCode => Object.hasOwn(ENERGY_ATTRIBUTE_BY_CODE, n),
]);
export const flag = z.boolean().optional();
export const side = z.enum(EFFECT_SIDES);
export const drawSide = z.enum(DRAW_SIDES).optional();
export const tag = z.enum(RULE_TAGS);
export const condition = z.strictObject({
  kind: z.enum(CONDITION_KINDS),
  counters: count.optional(),
  coinsRequired: count.optional(),
  headsRequired: count.optional(),
});
export const filter = z.enum(CARD_FILTERS);

const integer = z.number().int().min(-10000).max(10000);
const own = z.enum(["self", "own_board"]);
const either = z.enum(["self", "own_board", "both_boards"]);
const predicateNode: z.ZodType<CardPredicate> = z.lazy(
  () => predicates,
) as z.ZodType<CardPredicate>;
const predicates = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("category"), value: z.enum(CARD_CATEGORIES) }),
  z.strictObject({
    kind: z.literal("subtype"),
    value: z.enum(["item", "supporter", "pokemon_tool", "stadium"]),
  }),
  z.strictObject({
    kind: z.enum(["basic", "hasRuleBox", "hasDamageCounters", "hasEnergy"]),
    value: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("stage"), value: z.enum(POKEMON_STAGES) }),
  z.strictObject({ kind: z.literal("attribute"), value: energy }),
  z.strictObject({ kind: z.enum(["hasTrait", "excludeTrait"]), value: tag }),
  z.strictObject({ kind: z.enum(["name", "namePrefix", "hasAttackName"]), value: name }),
  z.strictObject({ kind: z.enum(["all", "any"]), predicates: predicateNode.array().max(16) }),
  z.strictObject({ kind: z.literal("not"), predicate: predicateNode }),
]);
export const cardPredicate: z.ZodType<CardPredicate> = boundedTree(predicateNode, 8, 1024);

export const modifier = z.strictObject({
  kind: z.enum(MODIFIER_KINDS).exclude(["delayed_knockout"]),
  scope: z.enum(MODIFIER_SCOPES),
  duration: z.enum(MODIFIER_DURATIONS),
  value: z.number().int().safe(),
  nextTurnOf: z.enum(seats).optional(),
  filter: z
    .strictObject({
      basic: flag,
      ruleBox: flag,
      requireTrait: tag.optional(),
      opponentActiveOnly: flag,
      defender: cardPredicate.optional(),
      attackerPredicate: cardPredicate.optional(),
      opponentAttackOnly: flag,
      excludeTrait: tag.optional(),
      excludeSlotId: identifier.optional(),
      attackSlotId: identifier.optional(),
      pokemonType: energy.optional(),
      sourceSlotId: identifier.optional(),
    })
    .optional(),
});
const boardConditionNode = z.strictObject({
  kind: z.literal("board_matches"),
  side,
  zone: z.enum(["active", "bench", "board"]),
  predicate: predicateNode.optional(),
  min: natural.optional(),
});
export const boardCondition: z.ZodType<Extract<ValueCondition, { kind: "board_matches" }>> =
  boundedTree(
    boardConditionNode as z.ZodType<Extract<ValueCondition, { kind: "board_matches" }>>,
    8,
    1024,
  );

const expr: z.ZodType<ValueExpr> = z.lazy(() => expressions) as z.ZodType<ValueExpr>;
const conditions = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("opponent_active_matches"), predicate: predicateNode }),
  z.strictObject({ kind: z.literal("own_stadium") }),
  z.strictObject({ kind: z.literal("moved_to_active_this_turn") }),
  z.strictObject({
    kind: z.literal("lost_on_last_opponent_turn"),
    byAttackDamage: flag,
    predicate: predicateNode.optional(),
  }),
  boardConditionNode,
  z.strictObject({ kind: z.literal("gte"), expr, min: integer }),
]);
const expressions = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("const"), value: integer }),
  z.strictObject({ kind: z.literal("add"), terms: expr.array().max(16) }),
  z.strictObject({ kind: z.literal("mul"), factor: integer, expr }),
  z.strictObject({ kind: z.literal("if"), cond: conditions, then: expr, else: expr.optional() }),
  z.strictObject({
    kind: z.literal("attached_energy_units"),
    scope: z.enum(["self", "opponent_active", "both_active", "own_board", "opponent_board"]),
    attribute: energy.optional(),
  }),
  z.strictObject({ kind: z.literal("attached_energy_cards"), scope: own, name: name.optional() }),
  z.strictObject({ kind: z.literal("damage_counters"), scope: z.literal("self") }),
  z.strictObject({ kind: z.literal("bench_count"), scope: z.enum(["own", "opponent", "both"]) }),
  z.strictObject({ kind: z.literal("taken_prizes"), scope: z.literal("opponent") }),
  z.strictObject({
    kind: z.literal("hand_cards"),
    scope: z.literal("opponent"),
    predicate: predicateNode.optional(),
  }),
  z.strictObject({
    kind: z.literal("zone_cards"),
    side: z.enum(["self", "opponent"]),
    zone: z.enum(["hand", "deck", "discard", "lost_zone"]),
    predicate: predicateNode.optional(),
  }),
  z.strictObject({
    kind: z.literal("board_count"),
    side: z.enum(["self", "opponent"]),
    zone: z.enum(["active", "bench", "board"]),
    predicate: predicateNode.optional(),
  }),
  z.strictObject({ kind: z.literal("effective_retreat"), scope: z.literal("opponent_active") }),
  z.strictObject({ kind: z.literal("surplus_energy") }),
]);
export const valueExpr: z.ZodType<ValueExpr> = boundedTree(expr, 8, 1024);
const target = cardPredicate.optional(),
  attackId = identifier.optional(),
  nonStacking = flag,
  blockedByAbilityProtection = flag;
const modifiers = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("damage_out"),
    scope: own,
    amount: integer,
    attacker: target,
    defender: target,
    opponentActiveOnly: flag,
    nonStacking,
  }),
  z.strictObject({
    kind: z.literal("damage_in"),
    scope: either,
    delta: integer,
    attacker: target,
    defender: target,
    opponentAttackOnly: flag,
    nonStacking,
  }),
  z.strictObject({
    kind: z.literal("max_hp"),
    perAttachedEnergy: energy.optional(),
    scope: either,
    delta: integer,
    target,
    nonStacking,
  }),
  z.strictObject({
    kind: z.literal("retreat_delta"),
    scope: either,
    delta: integer,
    target,
    nonStacking,
    activeOnly: flag,
  }),
  z.strictObject({ kind: z.literal("retreat_free"), scope: own, target }),
  z.strictObject({
    kind: z.literal("waive_attack_cost"),
    scope: z.literal("self"),
    minLostZone: natural.max(60).optional(),
    attackId,
  }),
  z.strictObject({
    kind: z.literal("reduce_colorless_cost"),
    scope: own,
    target,
    attackId,
    by: z.enum(["const", "opponent_taken_prizes", "opponent_board_matching"]),
    amount: natural.optional(),
    match: target,
    nonStacking,
  }),
  z.strictObject({
    kind: z.literal("remove_weakness"),
    scope: either,
    target,
    blockedByAbilityProtection,
  }),
  z.strictObject({
    kind: z.literal("override_weakness"),
    scope: z.enum(["opponent_board", "both_boards"]),
    target,
    attribute: energy,
    factor: count,
    blockedByAbilityProtection,
  }),
  z.strictObject({
    kind: z.literal("bench_limit"),
    scope: z.enum(["both_boards", "own_board"]),
    limit: natural.max(8),
    requiresOwnBoardMatch: target,
  }),
  z.strictObject({ kind: z.literal("tool_limit"), scope: own, limit: natural.max(60), target }),
  z.strictObject({
    kind: z.literal("immune_conditions"),
    cureExisting: z.literal(true).optional(),
    scope: either,
    conditions: z
      .enum(CONDITION_KINDS)
      .array()
      .min(1)
      .max(CONDITION_KINDS.length)
      .refine((list) => new Set(list).size === list.length),
    target,
  }),
]);
export const staticModifier = modifiers as z.ZodType<StaticModifierSpec>;
export const staticModifiers = z
  .custom<StaticModifierSpec[]>(
    (v) => Array.isArray(v) && v.length >= 1 && v.length <= 16,
    "Expected 1-16 static modifiers",
  )
  .pipe(staticModifier.array())
  .optional();

// Check discriminator coverage before the nominal/optional-field annotations erase inference.
type Missing =
  | Exclude<CardPredicate["kind"], z.output<typeof predicates>["kind"]>
  | Exclude<ValueExpr["kind"], z.output<typeof expressions>["kind"]>
  | Exclude<ValueCondition["kind"], z.output<typeof conditions>["kind"]>
  | Exclude<StaticModifierSpec["kind"], z.output<typeof modifiers>["kind"]>;
const exhaustive: [Missing] extends [never] ? true : never = true;
void exhaustive;
