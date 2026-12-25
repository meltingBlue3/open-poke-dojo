import { z } from "zod";
import { searchBuckets } from "@open-poke-dojo/engine";
import { cardPredicate, count, energy, name, flag, tag, filter } from "./schema-primitives.js";

export const lookTop = z.strictObject({
  kind: z.literal("look_top"),
  side: z.enum(["self", "opponent"]).optional(),
  reorder: z.literal(true).optional(),
  predicate: cardPredicate.optional(),
  count,
  pickCount: count.optional(),
  filter: z.enum(["supporter", "item", "trainer"]).optional(),
  remainderDestination: z.enum(["bottom", "deck_shuffle", "lost_zone", "discard"]).optional(),
  discardAndDraw: flag,
});

export const attachDeckEnergy = z.strictObject({
  kind: z.literal("attach_deck_energy"),
  max: count.max(60),
  attribute: energy.optional(),
  namePrefix: name.optional(),
  distinctAttributes: flag,
  lookTop: count.max(60).optional(),
  remainderDestination: z.literal("deck_shuffle").optional(),
  revealTop: flag,
  hostZone: z.enum(["board", "bench"]).optional(),
  toSource: flag,
  specialOnly: flag,
  anyEnergy: flag,
  sameHost: flag,
  distinctTargets: flag,
  hostTrait: tag.optional(),
  hostPredicate: cardPredicate.optional(),
  energyName: name.optional(),
});

export const searchDeck = z.strictObject({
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
  destination: z.literal("deck_top").optional(),
});

export function validEnergy(n: z.output<typeof attachDeckEnergy>) {
  return (
    (!n.lookTop || n.max <= n.lookTop) &&
    validSourceTarget(n) &&
    (!n.distinctAttributes || n.attribute === undefined) &&
    validEnergyTargets(n) &&
    validTopEnergy(n)
  );
}
function validSourceTarget(n: z.output<typeof attachDeckEnergy>) {
  return (
    !n.toSource ||
    (!n.distinctTargets &&
      !n.hostTrait &&
      !n.hostPredicate &&
      !n.namePrefix &&
      n.hostZone !== "bench")
  );
}
function validTopEnergy(n: z.output<typeof attachDeckEnergy>) {
  if (n.remainderDestination && !n.lookTop) return false;
  return !n.revealTop || (n.max === 1 && !n.lookTop && n.attribute !== undefined && !n.toSource);
}
function validEnergyTargets(n: z.output<typeof attachDeckEnergy>) {
  return (
    !(n.specialOnly && n.anyEnergy) &&
    !(n.sameHost && n.distinctTargets) &&
    (!(n.specialOnly || n.anyEnergy) || (!n.distinctAttributes && n.attribute === undefined)) &&
    (!n.distinctTargets || !!n.energyName) &&
    (!n.energyName || !!(n.specialOnly || n.anyEnergy))
  );
}
export function validSearch(n: z.output<typeof searchDeck>) {
  if (n.destination === "deck_top" && !validSearchTop(n)) return false;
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
function validSearchTop(n: z.output<typeof searchDeck>) {
  return (
    n.max === 1 &&
    n.reveal !== false &&
    n.filter !== "bench_basic" &&
    n.filter !== "bench_named" &&
    !n.buckets &&
    !n.secondPlayersFirstTurnMax
  );
}
export function validLookTop(n: z.output<typeof lookTop>) {
  if (n.reorder)
    return [n.pickCount, n.filter, n.predicate, n.remainderDestination, n.discardAndDraw].every(
      (value) => value === undefined,
    );
  if (n.side === "opponent") return false;
  if (n.discardAndDraw)
    return (
      n.count === 1 &&
      (n.pickCount ?? 1) === 1 &&
      !n.filter &&
      !n.predicate &&
      !n.remainderDestination
    );
  return (n.pickCount ?? 1) <= n.count;
}
