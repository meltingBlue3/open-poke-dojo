import {
  actionSource,
  type Action,
  type Decision,
  type PlayerPrompt,
} from "@open-poke-dojo/engine";
import { z } from "zod";
import { Id } from "./ids.js";
import { PrintId } from "./deck.js";
import type { ClientCommandEnvelope } from "./battle-types.js";
import { action, n, seat, sign, object, bool, definedFields } from "./battle-schema-common.js";
export const ActionSchema: z.ZodType<Action, z.ZodTypeDef, unknown> = z
  .union([
    action("attach_batch", { cards: Id.array().min(1), target: n }),
    action("card_action", {
      scriptId: Id.max(160),
      sourceRef: Id.max(80).refine((ref) => !!actionSource(ref)),
      targets: n.max(59).array().min(1).max(60).optional(),
    }),
    action("evolve", { card: Id, target: n, candy: Id.optional() }),
    action("tool", { card: Id, target: n }),
    action("role", { card: Id, target: n }),
    action("stadium", { card: Id }),
    action("use_stadium", {}),
    action("ability", { target: n, slot: Id, attachment: n.optional() }),
    action("assemble", { group: Id, parts: n.array() }),
    action("discard_self", { target: n }),
    action("trainer", { cards: Id.array().min(1) }),
    action("pass", {}),
    action("attack", { attack: Id }),
    action("play", { card: Id }),
    action("attach", { card: Id, target: n }),
    action("retreat", { bench: n, discard: n.array() }),
  ])
  .transform((a): Action => {
    if (a.kind === "card_action") {
      const { targets, ...base } = a;
      return targets === undefined ? base : { ...base, targets };
    }
    if (a.kind === "ability") {
      const { attachment, ...base } = a;
      return attachment === undefined ? base : { ...base, attachment };
    }
    if (a.kind === "evolve") {
      const { candy, ...base } = a;
      return candy === undefined ? base : { ...base, candy };
    }
    return a;
  });
export const DecisionSchema: z.ZodType<Decision, z.ZodTypeDef, unknown> = z.union([
  action("rps", { sign }),
  action("resolve", { index: n }),
  action("overflow", { indices: n.array() }),
  action("select_cards", { cards: Id.array() }),
  action("select_target", { target: Id }),
  action("allocate_counters", { allocations: n.array() }),
  action("choose_option", { option: n }),
  action("choose_order", { order: n.array() }),
  action("order", { choice: z.enum(["first", "second"]) }),
  action("placement", { active: z.string(), bench: Id.array() }),
  action("bonus", { count: n }),
  action("supplement", { bench: Id.array() }),
  action("prize", { slot: n }),
  action("prize", { slots: n.array() }),
  action("promote", { bench: n }),
]);
// Authenticated transport binds actorSeat. Only the coordinator schedules auto_continue.
export const command = { matchId: Id, commandId: Id };
export const ClientCommandEnvelopeSchema: z.ZodType<ClientCommandEnvelope, z.ZodTypeDef, unknown> =
  z.union([
    object({
      ...command,
      actionToken: Id,
      payload: object({ type: z.literal("action"), action: ActionSchema }),
    }),
    object({
      ...command,
      expectedPromptGeneration: n,
      payload: object({ type: z.literal("decision"), decision: DecisionSchema }),
    }),
  ]);
export const PromptSchema: z.ZodType<PlayerPrompt, z.ZodTypeDef, unknown> = object({
  attackNames: z.string().min(1).max(160).array().optional(),
  seat,
  generation: n,
  kind: z.enum([
    "order",
    "placement",
    "bonus",
    "supplement",
    "prize",
    "promote",
    "select_cards",
    "select_target",
    "allocate_counters",
    "choose_option",
    "choose_order",
    "rps",
    "resolve",
    "overflow",
  ]),
  options: z.union([z.string(), n]).array(),
  max: n,
  min: n.optional(),
  exact: n.optional(),
  reason: Id.optional(),
  targetSeat: seat.optional(),
  maxPerTarget: n.optional(),
  fixedPerTarget: n.positive().optional(),
  benchOptions: Id.array().optional(),
  canDecline: bool.optional(),
  overflow: z
    .union([object({ kind: z.literal("bench") }), object({ kind: z.literal("tools"), target: n })])
    .optional(),
  allowZero: bool.optional(),
  uniqueEntities: z.literal(true).optional(),
  zone: z.enum(["hand", "deck", "discard", "bench", "field", "prizes", "attachment"]).optional(),
  requiredUnits: n.positive().optional(),
  requiredCardGroup: object({ options: Id.array().min(1), min: n.positive() }).optional(),
  energyAllocation: object({
    mode: z.enum(["same", "distinct"]),
    hosts: object({ ref: Id, slots: n.array() }).array(),
  }).optional(),
  filterDesc: Id.optional(),
  targetBench: n.optional(),
  candidates: z
    .union([
      object({ searchRef: Id, print: PrintId }),
      object({ searchRef: Id, print: PrintId, units: n.positive() }),
      object({ searchRef: Id, print: PrintId, bucket: Id }),
      object({ searchRef: Id, print: PrintId, bucket: Id, bucketLimit: n.positive() }),
      object({ searchRef: Id, print: PrintId, owner: seat, host: n }),
      object({ searchRef: Id, print: PrintId, owner: seat }),
    ])
    .array()
    .optional(),
  total: n.optional(),
}).transform((p): PlayerPrompt => ({
  ...definedFields(p),
  kind: p.kind,
  seat: p.seat,
  generation: p.generation,
  max: p.max,
  options: p.options,
}));
