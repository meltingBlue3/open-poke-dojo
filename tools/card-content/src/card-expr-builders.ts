import { cardPredicate, valueExpr, staticModifier } from "@open-poke-dojo/cards";
import type {
  CardPredicate,
  ValueExpr,
  ValueCondition,
  StaticModifierSpec,
  CardDefinition,
  EnergyAttributeCode,
  RuleTag,
} from "@open-poke-dojo/engine";

// Called after schema validation, so the data is plain and bounded. Unlike a JSON
// stringify/parse round trip this does not coerce nonfinite numbers or invalid inputs.
export function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as T;
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, compact(v)]),
    ) as T;
  return value;
}
const predicate = (input: CardPredicate): CardPredicate => compact(cardPredicate.parse(input));
const expression = (input: ValueExpr): ValueExpr => compact(valueExpr.parse(input));
const modifier = (input: StaticModifierSpec): StaticModifierSpec =>
  compact(staticModifier.parse(input));

export const pred = {
  category: (value: CardDefinition["category"]): CardPredicate =>
    predicate({ kind: "category", value }),
  pokemon: (): CardPredicate => predicate({ kind: "category", value: "pokemon" }),
  trainer: (): CardPredicate => predicate({ kind: "category", value: "trainer" }),
  energy: (): CardPredicate => predicate({ kind: "category", value: "energy" }),
  basic: (value = true): CardPredicate => predicate({ kind: "basic", value }),
  stage: (
    value: NonNullable<Extract<CardDefinition, { category: "pokemon" }>["stage"]>,
  ): CardPredicate => predicate({ kind: "stage", value }),
  attribute: (value: EnergyAttributeCode): CardPredicate => predicate({ kind: "attribute", value }),
  hasTrait: (value: RuleTag): CardPredicate => predicate({ kind: "hasTrait", value }),
  excludeTrait: (value: RuleTag): CardPredicate => predicate({ kind: "excludeTrait", value }),
  hasRuleBox: (value = true): CardPredicate => predicate({ kind: "hasRuleBox", value }),
  hasDamageCounters: (value = true): CardPredicate =>
    predicate({ kind: "hasDamageCounters", value }),
  name: (value: string): CardPredicate => predicate({ kind: "name", value }),
  namePrefix: (value: string): CardPredicate => predicate({ kind: "namePrefix", value }),
  all: (...predicates: CardPredicate[]): CardPredicate => predicate({ kind: "all", predicates }),
  any: (...predicates: CardPredicate[]): CardPredicate => predicate({ kind: "any", predicates }),
  not: (predicateValue: CardPredicate): CardPredicate =>
    predicate({ kind: "not", predicate: predicateValue }),
};

// ValueCondition is validated by the same schema as an authored conditional expression.
function condition(input: ValueCondition): ValueCondition {
  const validated = expression({ kind: "if", cond: input, then: { kind: "const", value: 0 } });
  if (validated.kind !== "if") throw Error("Invalid condition");
  return validated.cond;
}
type Expr<K extends ValueExpr["kind"]> = Extract<ValueExpr, { kind: K }>;
export const expr = {
  constant: (value: number): ValueExpr => expression({ kind: "const", value }),
  add: (...terms: ValueExpr[]): ValueExpr => expression({ kind: "add", terms }),
  mul: (factor: number, expr: ValueExpr): ValueExpr => expression({ kind: "mul", factor, expr }),
  when: (cond: ValueCondition, then: ValueExpr, otherwise?: ValueExpr): ValueExpr =>
    expression({ kind: "if", cond, then, ...(otherwise === undefined ? {} : { else: otherwise }) }),
  attachedEnergyUnits: (
    scope: Expr<"attached_energy_units">["scope"] = "self",
    attribute?: EnergyAttributeCode,
  ): ValueExpr =>
    expression({
      kind: "attached_energy_units",
      scope,
      ...(attribute === undefined ? {} : { attribute }),
    }),
  attachedEnergyCards: (
    scope: Expr<"attached_energy_cards">["scope"] = "self",
    name?: string,
  ): ValueExpr =>
    expression({ kind: "attached_energy_cards", scope, ...(name === undefined ? {} : { name }) }),
  damageCounters: (): ValueExpr => expression({ kind: "damage_counters", scope: "self" }),
  benchCount: (scope: Expr<"bench_count">["scope"] = "own"): ValueExpr =>
    expression({ kind: "bench_count", scope }),
  takenPrizes: (): ValueExpr => expression({ kind: "taken_prizes", scope: "opponent" }),
  handCards: (predicate?: CardPredicate): ValueExpr =>
    expression({
      kind: "hand_cards",
      scope: "opponent",
      ...(predicate === undefined ? {} : { predicate }),
    }),
  zoneCards: (
    side: Expr<"zone_cards">["side"],
    zone: Expr<"zone_cards">["zone"],
    predicate?: CardPredicate,
  ): ValueExpr =>
    expression({
      kind: "zone_cards",
      side,
      zone,
      ...(predicate === undefined ? {} : { predicate }),
    }),
  boardCount: (
    side: Expr<"board_count">["side"],
    zone: Expr<"board_count">["zone"],
    predicate?: CardPredicate,
  ): ValueExpr =>
    expression({
      kind: "board_count",
      side,
      zone,
      ...(predicate === undefined ? {} : { predicate }),
    }),
  surplusEnergy: (): ValueExpr => expression({ kind: "surplus_energy" }),
  cond: {
    opponentActiveMatches: (predicate: CardPredicate): ValueCondition =>
      condition({ kind: "opponent_active_matches", predicate }),
    ownStadium: (): ValueCondition => condition({ kind: "own_stadium" }),
    boardMatches: (
      spec: Omit<Extract<ValueCondition, { kind: "board_matches" }>, "kind">,
    ): ValueCondition => condition({ ...spec, kind: "board_matches" }),
    gte: (expr: ValueExpr, min: number): ValueCondition => condition({ kind: "gte", expr, min }),
  },
};
type Mod<K extends StaticModifierSpec["kind"]> = Omit<
  Extract<StaticModifierSpec, { kind: K }>,
  "kind"
>;
export const staticMod = {
  damageOut: (spec: Mod<"damage_out">): StaticModifierSpec =>
    modifier({ ...spec, kind: "damage_out" }),
  damageIn: (spec: Mod<"damage_in">): StaticModifierSpec =>
    modifier({ ...spec, kind: "damage_in" }),
  maxHp: (spec: Mod<"max_hp">): StaticModifierSpec => modifier({ ...spec, kind: "max_hp" }),
  retreatDelta: (spec: Mod<"retreat_delta">): StaticModifierSpec =>
    modifier({ ...spec, kind: "retreat_delta" }),
  retreatFree: (spec: Mod<"retreat_free">): StaticModifierSpec =>
    modifier({ ...spec, kind: "retreat_free" }),
  waiveAttackCost: (spec: Mod<"waive_attack_cost">): StaticModifierSpec =>
    modifier({ ...spec, kind: "waive_attack_cost" }),
  reduceColorlessCost: (spec: Mod<"reduce_colorless_cost">): StaticModifierSpec =>
    modifier({ ...spec, kind: "reduce_colorless_cost" }),
  removeWeakness: (spec: Mod<"remove_weakness">): StaticModifierSpec =>
    modifier({ ...spec, kind: "remove_weakness" }),
  overrideWeakness: (spec: Mod<"override_weakness">): StaticModifierSpec =>
    modifier({ ...spec, kind: "override_weakness" }),
  benchLimit: (spec: Mod<"bench_limit">): StaticModifierSpec =>
    modifier({ ...spec, kind: "bench_limit" }),
  immuneConditions: (spec: Mod<"immune_conditions">): StaticModifierSpec =>
    modifier({ ...spec, kind: "immune_conditions" }),
  toolLimit: (spec: Mod<"tool_limit">): StaticModifierSpec =>
    modifier({ ...spec, kind: "tool_limit" }),
};
