import { z } from "zod";
import { supportsAvailabilityEntry, type EffectNode } from "@open-poke-dojo/engine";
import { cardPredicate, count, natural, drawSide, flag } from "./schema-primitives.js";

export const handEffectSchemas = [
  z.strictObject({
    kind: z.literal("move_hand"),
    destination: z.enum(["discard", "deck", "bottom"]),
    count: z.union([count, z.literal("all")]).optional(),
    min: natural.optional(),
    max: count.optional(),
    side: drawSide,
  }),
  z.strictObject({
    kind: z.literal("inspect_hand"),
    destination: z.enum(["bench", "discard"]),
    predicate: cardPredicate.optional(),
    max: z.union([count, z.literal("all")]).optional(),
  }),
] as const;

export const choiceSchemas = (node: z.ZodType<EffectNode>) =>
  [
    z.strictObject({
      kind: z.literal("choose"),
      orderAll: flag,
      branches: z.array(z.array(node)).min(1),
      onlyAvailable: flag,
    }),
  ] as const;

export function validDiscardHandShape(n: {
  count?: number | "all" | undefined;
  destination: string;
  side?: string | undefined;
  min?: number | undefined;
  max?: number | undefined;
}) {
  if (n.count !== "all" && (n.side === "both" || n.destination !== "discard")) return false;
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
