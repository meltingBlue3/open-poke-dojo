import { z } from "zod";
import { supportsAvailabilityEntry, type EffectNode } from "@open-poke-dojo/engine";
import { cardPredicate, count, natural, side, flag } from "./schema-primitives.js";

export const handEffectSchemas = [
  z.strictObject({
    kind: z.literal("discard_hand_cards"),
    count: count.optional(),
    min: natural.optional(),
    max: count.optional(),
    side: side.optional(),
  }),
  z.strictObject({
    kind: z.literal("inspect_discard_opponent_hand"),
    predicate: cardPredicate,
    max: count,
  }),
] as const;

export const choiceSchemas = (node: z.ZodType<EffectNode>) =>
  [
    z.strictObject({
      kind: z.literal("choose_one"),
      branches: z.array(z.array(node)).min(1),
      onlyAvailable: flag,
    }),
    z.strictObject({
      kind: z.literal("choose_order"),
      branches: z.array(z.array(node)).min(1),
    }),
  ] as const;

export function validDiscardHandShape(n: {
  count?: number | undefined;
  min?: number | undefined;
  max?: number | undefined;
}) {
  return n.count !== undefined
    ? n.min === undefined && n.max === undefined
    : n.min !== undefined && n.max !== undefined && n.min <= n.max;
}

export function validFilteredChoice(n: {
  onlyAvailable?: boolean | undefined;
  branches: EffectNode[][];
}) {
  return !n.onlyAvailable || n.branches.every((branch) => supportsAvailabilityEntry(branch[0]));
}
