import { z } from "zod";
import { isHandCost, validCosts, type EffectNode } from "@open-poke-dojo/engine";
import {
  boardCondition,
  cardPredicate,
  refine,
  identifier,
  name,
  count,
  natural,
  energy,
  flag,
  side,
  drawSide,
  tag,
  modifier,
  condition,
  filter,
} from "./schema-primitives.js";
import { boundedTree } from "./schema-budget.js";
import {
  lookTop,
  attachDeckEnergy,
  searchDeck,
  validEnergy,
  validSearch,
  validLookTop,
} from "./schema-deck-effects.js";
import {
  handEffectSchemas,
  choiceSchemas,
  validDiscardHandShape,
  validFilteredChoice,
} from "./schema-hand-effects.js";
export { checkEffectWork } from "./schema-effect-work.js";

const params = z
  .custom<Record<string, unknown>>(
    (p) =>
      p !== null && typeof p === "object" && !Array.isArray(p) && Reflect.ownKeys(p).length <= 16,
  )
  .pipe(z.record(identifier, z.union([z.string().max(160), z.number().finite(), z.boolean()])));
const node: z.ZodType<EffectNode> = z.lazy(() => validated) as unknown as z.ZodType<EffectNode>;
const union = z.discriminatedUnion("kind", [
  ...handEffectSchemas,
  z.strictObject({
    kind: z.literal("return_pokemon"),
    target: z.literal("source").optional(),
    destination: z.enum(["discard", "deck"]).optional(),
    excludeVAndGX: flag,
    keepAttachments: flag,
    excludeSourceName: flag,
  }),
  z.strictObject({
    kind: z.literal("heal"),
    target: z.enum(["source", "own_board", "active", "bench"]),
    amount: z.union([count.multipleOf(10), z.literal("all")]),
    count: count.max(8).optional(),
  }),
  z.strictObject({
    kind: z.literal("discard_attached_energy"),
    target: z.enum(["source", "board", "active", "opponent_active"]),
    count: z.union([count.max(60), z.enum(["all", "any"])]).optional(),
    attribute: energy.optional(),
    specialOnly: flag,
    destination: z.enum(["discard", "deck_top"]).optional(),
  }),
  z.strictObject({
    kind: z.literal("place_counter"),
    count,
    target: z.literal("source").optional(),
  }),
  z.strictObject({ kind: z.literal("shuffle_deck"), reveal: count.max(60).optional() }),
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
    kind: z.literal("sequence"),
    repeat: count.optional(),
    forEach: side.optional(),
    nodes: z.array(node),
  }),
  z.strictObject({ kind: z.literal("optional"), nodes: z.array(node) }),
  z.strictObject({
    kind: z.literal("conditional"),
    condition: z.union([z.enum(["has_hand", "has_deck", "has_bench"]), boardCondition]),
    then: z.array(node),
    otherwise: z.array(node).optional(),
  }),
  ...choiceSchemas(node),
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
    kind: z.literal("pay_discard_cost"),
    destination: z.literal("lost_zone").optional(),
    filter: z.enum(["energy", "fire_energy", "item"]).optional(),
    predicate: cardPredicate.optional(),
    count,
  }),
  z.strictObject({
    kind: z.literal("shuffle_opponent_hand_cards"),
    count,
  }),
  z.strictObject({
    kind: z.literal("remove_field_card"),
    scope: z.literal("opponent_active").optional(),
    all: flag,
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
  lookTop,
  attachDeckEnergy,
  z.strictObject({
    kind: z.literal("evolve_from_deck"),
    trait: tag.optional(),
    target: z.enum(["board", "source", "bench"]).optional(),
    max: z.number().int().positive().optional(),
    ignoreTiming: flag,
  }),
  searchDeck,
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
    benchPredicate: cardPredicate.optional(),
    basicOnly: flag,
    healOutgoing: count.multipleOf(10).optional(),
  }),

  z.strictObject({
    kind: z.literal("move_counters"),
    max: count,
    from: z.literal("each").optional(),
  }),
  z.strictObject({
    kind: z.literal("allocate_damage_counters"),
    zone: z.enum(["bench", "board"]).optional(),
    total: count,
    perTarget: count.optional(),
    fixedPerTarget: flag,
    optional: flag,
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

  z.strictObject({
    kind: z.literal("behavior"),
    id: identifier.refine((id) => !id.startsWith("verify.")),
    params: params.optional(),
  }),
]);
type Raw = z.output<typeof union>;
type Of<K extends Raw["kind"]> = Extract<Raw, { kind: K }>;
type Missing = Exclude<EffectNode["kind"], Raw["kind"]>;
const exhaustive: [Missing] extends [never] ? true : never = true;
void exhaustive;
export const packageEffectKinds: ReadonlyArray<EffectNode["kind"]> = [
  ...union.optionsMap.keys(),
] as Raw["kind"][];
function validBench(n: Of<"bench_from_discard">) {
  if (!n.onPlaced) return true;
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
function validEffectEnergy(n: Of<"attach_effect_energy">) {
  return (
    (!n.sameHost || (n.target === "board" && !n.anyEnergy && n.attribute !== undefined)) &&
    (n.min === undefined || n.min <= n.max) &&
    (!n.anyEnergy || (n.zone === "discard" && n.attribute === undefined))
  );
}
function validModifierFilters(n: Of<"modifier">) {
  const { kind, filter } = n.modifier;
  if (!filter) return true;
  if (filter.defender && kind !== "damage_out") return false;
  return (
    (!filter.attackerPredicate && filter.opponentAttackOnly === undefined) ||
    kind === "damage_in" ||
    kind === "prevent_attack_damage"
  );
}
function validModifier(n: Of<"modifier">) {
  if (!validModifierFilters(n)) return false;
  if (n.modifier.kind === "attack_coin_flip")
    return (
      n.modifier.scope === "entity" &&
      n.modifier.duration.startsWith("until_end") &&
      n.modifier.value === 1
    );
  if (n.modifier.duration === "until_match_end" || n.modifier.kind === "attack_damage_prize")
    return (
      n.side === "self" &&
      n.modifier.scope === "seat" &&
      n.modifier.duration === "until_match_end" &&
      (n.modifier.kind === "damage_out" || n.modifier.kind === "attack_damage_prize") &&
      n.modifier.filter?.opponentActiveOnly === true &&
      n.modifier.value > 0
    );
  return true;
}
function validSwitch(n: Of<"switch_active">) {
  if ((n.benchTraits || n.benchPredicate) && n.target !== "bench") return false;
  return !(n.basicOnly || n.healOutgoing) || (n.side === "self" && n.target === "active");
}
function validFieldRemoval(n: Of<"remove_field_card">) {
  return (
    (!n.scope || (n.targets.length === 1 && n.targets[0] === "pokemon_tool")) &&
    (!n.all || (n.scope === "opponent_active" && n.max === undefined))
  );
}
function validEnergyDiscard(n: Of<"discard_attached_energy">) {
  if (n.target === "opponent_active") return n.attribute === undefined && n.count !== "any";
  if (n.specialOnly !== undefined || n.destination !== undefined) return false;
  if (n.target === "active")
    return n.attribute === undefined && (n.count === "all" || typeof n.count === "number");
  return n.attribute !== undefined && (n.count === "all" || n.count === "any");
}
function validBoardEffect(n: Raw) {
  switch (n.kind) {
    case "return_pokemon":
      return n.target
        ? !(n.excludeSourceName || n.excludeVAndGX || (n.keepAttachments && n.destination))
        : !n.destination;
    case "discard_attached_energy":
      return validEnergyDiscard(n);
    case "sequence":
      return !(n.repeat && n.forEach);
    case "heal":
      return n.target === "bench"
        ? !!n.count && n.amount === "all"
        : !n.count && (n.target !== "active" || n.amount === "all");
    case "evolve_from_deck":
      return n.target !== "bench" || (!!n.ignoreTiming && !n.trait && !!n.max);

    default:
      return true;
  }
}
function validChoiceEffect(n: Raw) {
  switch (n.kind) {
    case "inspect_hand":
      return n.destination === "bench" ? !n.predicate && !n.max : !!n.predicate && !!n.max;

    case "move_hand":
      return validDiscardHandShape(n);
    case "select_cards":
      return n.min <= n.max;
    case "choose":
      return !(n.onlyAvailable && n.orderAll) && validFilteredChoice(n);
    case "bench_from_discard":
      return validBench(n);
    case "attach_effect_energy":
      return validEffectEnergy(n);
    case "allocate_damage_counters":
      return !n.fixedPerTarget || (!!n.perTarget && n.total % n.perTarget === 0);
    default:
      return true;
  }
}
function valid(n: Raw) {
  switch (n.kind) {
    case "modifier":
      return validModifier(n);
    case "look_top":
      return validLookTop(n);
    case "switch_active":
      return validSwitch(n);
    case "recover_discard":
      return n.buckets ? !n.filters && !n.max : !!n.filters && !!n.max;
    case "remove_field_card":
      return validFieldRemoval(n);
    case "attach_deck_energy":
      return validEnergy(n);
    case "search_deck":
      return validSearch(n);
    default:
      return validBoardEffect(n) && validChoiceEffect(n);
  }
}
const validated = refine(
  union,
  [
    (n) => n.kind !== "pay_discard_cost" || !(n.filter && n.predicate),
    "Cost filter and predicate are mutually exclusive",
  ],
  [
    (n) => n.kind !== "evolve_from_deck" || n.target !== "source" || (n.max ?? 1) === 1,
    "Source evolution may select only one host",
  ],
  [valid, "Invalid search limits"],
);
export const effectNode = boundedTree(node, 32, 65536);
export const effects = (min = 0): z.ZodType<EffectNode[]> =>
  z
    .custom<EffectNode[]>((v) => Array.isArray(v) && v.length <= 4096, "EFFECT_LIMIT")
    .pipe(boundedTree(node.array().min(min), 32, 65536))
    .refine(
      (nodes) => !nodes.some((n) => isHandCost(n) && n.predicate) || validCosts(nodes),
      "Predicate costs must precede unrestricted costs and cannot overlap other restricted costs",
    );
