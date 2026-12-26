import { z } from "zod";
import {
  count,
  natural,
  flag,
  side,
  drawSide,
  energy,
  cardPredicate,
} from "./schema-primitives.js";

// Only frozen V2 definitions pass through here. Validate the old payload before
// moving fields so it cannot inject a different script or override a destination.
type RecordValue = Record<string, unknown>;
type Convert = (fields: RecordValue) => RecordValue;
function translate(target: RecordValue, shape: z.ZodRawShape = {}, asParams = false): Convert {
  const schema = z.strictObject(shape);
  return (fields) => {
    const parsed = schema.parse(fields);
    if (!asParams) return { ...target, ...parsed };
    if (target.id === "hand.return-pokemon") delete parsed.filter;
    return Object.keys(parsed).length ? { ...target, params: parsed } : target;
  };
}
const conversions: Record<string, Convert> = {
  exchange_prize: (fields) => {
    z.strictObject({ filter: z.literal("basic_pokemon") }).parse(fields);
    return { kind: "behavior", id: "prize.exchange", params: { consumeSource: true } };
  },
  clear_conditions: translate({ kind: "behavior", id: "cure.conditions" }),
  devolve: translate(
    { kind: "behavior", id: "devolve" },
    { destination: z.enum(["deck", "discard", "hand"]).optional() },
    true,
  ),
  heal_bench: translate({ kind: "heal", target: "bench", amount: "all" }, { count: count.max(8) }),
  heal_team: translate({ kind: "heal", target: "own_board", amount: "all" }),
  heal_all: translate({ kind: "heal", target: "active", amount: "all" }),
  evolve_bench: translate(
    { kind: "evolve_from_deck", target: "bench", ignoreTiming: true },
    { max: count },
  ),
  move_counters_from_each: translate({ kind: "move_counters", from: "each" }, { max: count }),
  shuffle_opponent_hand_card: translate({ kind: "shuffle_opponent_hand_cards", count: 1 }),
  pay_lost_zone_cost: translate(
    { kind: "pay_discard_cost", destination: "lost_zone" },
    { count, filter: z.enum(["energy", "fire_energy", "item"]).optional() },
  ),
  discard_all_self_energy: translate({
    kind: "discard_attached_energy",
    target: "active",
    count: "all",
  }),
  discard_energy_units: translate(
    { kind: "discard_attached_energy", target: "active" },
    { count: count.max(60) },
  ),
  discard_opponent_energy: translate(
    { kind: "discard_attached_energy", target: "opponent_active" },
    {
      count: z.union([count.max(60), z.literal("all")]).optional(),
      specialOnly: flag,
      destination: z.enum(["discard", "deck_top"]).optional(),
    },
  ),
  discard_source: translate({ kind: "return_pokemon", target: "source", destination: "discard" }),
  shuffle_source: translate({ kind: "return_pokemon", target: "source", destination: "deck" }),
  return_source_with_attachments: translate({
    kind: "return_pokemon",
    target: "source",
    keepAttachments: true,
  }),
  trainer_hand_lock: translate({ kind: "behavior", id: "lock.trainers" }),
  hand_play_lock: translate({ kind: "behavior", id: "lock.hand" }),
  delayed_knockout: translate({ kind: "behavior", id: "knockout.at-end" }),
  lock_attack: translate({ kind: "behavior", id: "lock.attack" }),
  knock_out_source: translate({ kind: "behavior", id: "knockout.source" }),
  knock_out_opponent: translate({ kind: "behavior", id: "knockout.defender" }),
  swap_hand_deck_top: translate({ kind: "behavior", id: "exchange.hand-top" }),
  discard_top: translate(
    { kind: "behavior", id: "mill.deck" },
    { side, count: count.max(60) },
    true,
  ),
  discard_bench_to: translate(
    { kind: "behavior", id: "bench.reduce" },
    { side, remaining: natural.max(8) },
    true,
  ),
  return_hand_card: translate(
    { kind: "behavior", id: "hand.return-pokemon" },
    { count: count.max(60), filter: z.literal("pokemon") },
    true,
  ),
  reveal_shuffle: (fields) => ({
    kind: "shuffle_deck",
    reveal: z.strictObject({ count }).parse(fields).count,
  }),
  discard_hand: translate({ kind: "move_hand", destination: "discard", count: "all" }),
  discard_hand_cards: translate(
    { kind: "move_hand", destination: "discard" },
    {
      count: count.optional(),
      min: natural.optional(),
      max: count.optional(),
      side: side.optional(),
    },
  ),
  return_hand: translate(
    { kind: "move_hand", count: "all" },
    { side: drawSide, destination: z.enum(["bottom", "deck"]) },
  ),
  inspect_discard_opponent_hand: translate(
    { kind: "inspect_hand", destination: "discard" },
    { predicate: cardPredicate, max: count },
  ),
  bench_opponent_hand_basics: translate({ kind: "inspect_hand", destination: "bench" }),
  inspect_discard_opponent_supporters: translate({
    kind: "inspect_hand",
    destination: "discard",
    predicate: { kind: "subtype", value: "supporter" },
    max: "all",
  }),
  choose_one: (fields) => ({ kind: "choose", ...fields }),
  discard_prize_attach_energy: translate({ kind: "behavior", id: "prize.energy" }),
  move_basic_energy: translate(
    { kind: "behavior", id: "energy.transfer" },
    { attribute: energy.optional() },
    true,
  ),
};

export function normalizeLegacyEffects(value: unknown, depth = 0): unknown {
  if (depth > 64) throw Error("EFFECT_LIMIT");
  if (Array.isArray(value)) return value.map((child) => normalizeLegacyEffects(child, depth + 1));
  if (!value || typeof value !== "object") return value;
  const { kind, ...fields } = value as RecordValue;
  if (typeof kind === "string" && Object.hasOwn(conversions, kind))
    return conversions[kind]!(
      Object.fromEntries(
        Object.entries(fields).map(([key, child]) => [
          key,
          normalizeLegacyEffects(child, depth + 1),
        ]),
      ),
    );
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, normalizeLegacyEffects(child, depth + 1)]),
  );
}
