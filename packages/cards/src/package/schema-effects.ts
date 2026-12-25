import { z } from "zod";
import { searchBuckets, type EffectNode } from "@open-poke-dojo/engine";
import {
  cardPredicate,
  boardCondition,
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
import { simpleEffectKinds, type internalEffectKinds } from "./schema-effect-kinds.js";
export { checkEffectWork } from "./schema-effect-work.js";

const params = z
  .custom<Record<string, unknown>>(
    (p) =>
      p !== null && typeof p === "object" && !Array.isArray(p) && Reflect.ownKeys(p).length <= 16,
  )
  .pipe(z.record(identifier, z.union([z.string().max(160), z.number().finite(), z.boolean()])));
const node: z.ZodType<EffectNode> = z.lazy(() => validated) as unknown as z.ZodType<EffectNode>;
const union = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(simpleEffectKinds) }),
  z.strictObject({ kind: z.literal("discard_hand_cards"), count, side: side.optional() }),
  z.strictObject({ kind: z.literal("return_pokemon"), excludeVAndGX: flag }),
  z.strictObject({ kind: z.literal("move_basic_energy"), attribute: energy.optional() }),
  z.strictObject({ kind: z.literal("heal_bench"), count: count.max(8) }),
  z.strictObject({ kind: z.literal("prize_swap"), i: natural.max(5), j: natural.max(5) }),
  z.strictObject({ kind: z.literal("exchange_prize"), filter: z.literal("basic_pokemon") }),
  z.strictObject({ kind: z.literal("discard_energy_units"), count: count.max(60) }),
  z.strictObject({
    kind: z.literal("discard_attached_energy"),
    attribute: energy,
    target: z.enum(["source", "board"]),
    count: z.enum(["all", "any"]),
  }),
  z.strictObject({
    kind: z.literal("discard_opponent_energy"),
    count: z.union([count.max(60), z.literal("all")]).optional(),
    specialOnly: flag,
  }),
  z.strictObject({
    kind: z.literal("place_counter"),
    count,
    target: z.literal("source").optional(),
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
    condition: z.union([z.enum(["has_hand", "has_deck", "has_bench"]), boardCondition]),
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
    kind: z.enum(["reveal_shuffle", "shuffle_opponent_hand_cards"]),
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
    predicate: cardPredicate.optional(),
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
    hostPredicate: cardPredicate.optional(),
    energyName: name.optional(),
  }),
  z.strictObject({ kind: z.literal("evolve_bench"), max: count }),
  z.strictObject({ kind: z.literal("evolve_from_deck"), trait: tag }),
  z.strictObject({
    kind: z.literal("search_deck"),
    predicate: cardPredicate.optional(),
    secondPlayersFirstTurnMax: count.max(3).optional(),
    upTo: flag,
    allowZero: flag,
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

  z.strictObject({ kind: z.literal("behavior"), id: identifier, params: params.optional() }),
]);
type Raw = z.output<typeof union>;
type Of<K extends Raw["kind"]> = Extract<Raw, { kind: K }>;
type Missing = Exclude<EffectNode["kind"], Raw["kind"] | (typeof internalEffectKinds)[number]>;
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
function validModifier(n: Of<"modifier">) {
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
function validEnergy(n: Of<"attach_deck_energy">) {
  return (
    (!n.lookTop || n.max <= n.lookTop) &&
    (!n.toSource || (!n.distinctTargets && !n.hostTrait && !n.hostPredicate && !n.namePrefix)) &&
    (!n.distinctAttributes || n.attribute === undefined) &&
    validEnergyTargets(n)
  );
}
function validEnergyTargets(n: Of<"attach_deck_energy">) {
  return (
    !(n.specialOnly && n.anyEnergy) &&
    !(n.sameHost && n.distinctTargets) &&
    (!(n.specialOnly || n.anyEnergy) || (!n.distinctAttributes && n.attribute === undefined)) &&
    (!n.distinctTargets || !!n.energyName) &&
    (!n.energyName || !!(n.specialOnly || n.anyEnergy))
  );
}
function validSearch(n: Of<"search_deck">) {
  if (n.secondPlayersFirstTurnMax !== undefined && (n.filter !== "basic_energy" || n.max !== 1))
    return false;
  if (n.namePrefix && n.filter !== "pokemon") return false;
  if ((n.filter === "bench_named") !== (n.name !== undefined)) return false;
  if ((n.filter === "basic_pokemon_or_energy") !== (n.attribute !== undefined)) return false;
  if (n.noRuleBox !== undefined && n.filter !== "bench_basic") return false;
  if (n.buckets)
    return (
      n.max === undefined &&
      n.filter === undefined &&
      n.maxHp === undefined &&
      !(
        n.buckets.includes("pokemon") &&
        n.buckets.some((b) => b === "evolution" || b === "water_pokemon")
      )
    );
  return (
    n.max !== undefined &&
    (n.maxHp === undefined || n.filter === "bench_basic" || n.filter === "pokemon")
  );
}
function validSwitch(n: Of<"switch_active">) {
  if (n.benchTraits && n.target !== "bench") return false;
  return !(n.basicOnly || n.healOutgoing) || (n.side === "self" && n.target === "active");
}
function valid(n: Raw) {
  switch (n.kind) {
    case "bench_from_discard":
      return validBench(n);
    case "attach_effect_energy":
      return validEffectEnergy(n);
    case "allocate_damage_counters":
      return !n.fixedPerTarget || (!!n.perTarget && n.total % n.perTarget === 0);
    case "modifier":
      return validModifier(n);
    case "look_top":
      return (n.pickCount ?? 1) <= n.count;
    case "switch_active":
      return validSwitch(n);
    case "recover_discard":
      return n.buckets ? !n.filters && !n.max : !!n.filters && !!n.max;
    case "attach_deck_energy":
      return validEnergy(n);
    case "search_deck":
      return validSearch(n);
    default:
      return true;
  }
}
const validated = union.refine(valid, "Invalid search limits");
export const effectNode = boundedTree(node, 32, 65536);
export const effects = (min = 0): z.ZodType<EffectNode[]> =>
  z
    .custom<EffectNode[]>((v) => Array.isArray(v) && v.length <= 4096, "EFFECT_LIMIT")
    .pipe(boundedTree(node.array().min(min), 32, 65536));
