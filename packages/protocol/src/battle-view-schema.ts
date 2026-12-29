import type { EnergyAttributeCode, SeatId } from "@open-poke-dojo/engine";
import { z } from "zod";
import { Id } from "./ids.js";
import { PrintId } from "./deck.js";
import type { BattleObserverRole, ObserverView, ProjectedEvent } from "./battle-types.js";
import { n, seat, sign, winner, object, bool, definedFields } from "./battle-schema-common.js";
import { ActionSchema, PromptSchema } from "./battle-command-schema.js";
export const event: z.ZodType<ProjectedEvent, z.ZodTypeDef, unknown> = z.union([
  object({ type: z.literal("returned"), seat, print: PrintId }),
  object({ type: z.literal("attack"), seat, attack: Id, print: PrintId.optional() }).transform(
    (e): { type: "attack"; seat: SeatId; attack: string; print?: number } =>
      e.print === undefined
        ? { type: e.type, seat: e.seat, attack: e.attack }
        : { type: e.type, seat: e.seat, attack: e.attack, print: e.print },
  ),
  object({ type: z.literal("attackCopied"), seat, attack: Id, print: PrintId }),
  object({
    type: z.literal("coinFlipped"),
    seat,
    flips: bool.array().min(1),
    print: PrintId.optional(),
  }).transform((e): { type: "coinFlipped"; seat: SeatId; flips: boolean[]; print?: number } =>
    e.print === undefined
      ? { type: e.type, seat: e.seat, flips: e.flips }
      : { type: e.type, seat: e.seat, flips: e.flips, print: e.print },
  ),
  object({ type: z.literal("damage"), seat, target: z.literal("active"), D6: n }),
  object({ type: z.literal("damage"), seat, target: z.literal("bench"), bench: n, D6: n }),
  object({
    type: z.enum(["cardsInspected", "cardsRevealed", "cardsDiscarded", "cardsLost", "trainerUsed"]),
    seat,
    prints: PrintId.array(),
  }),
  object({ type: z.enum(["deckShuffled", "switched", "handDeckTopSwapped"]), seat }),
  object({ type: z.literal("trainerCheck"), seat, passed: bool }),
  object({
    type: z.enum(["effectBlocked", "damageCountersPlaced", "damageCountersMoved"]),
    seat,
    count: n,
  }),
]);
const energy = z
  .number()
  .int()
  .refine((v): v is EnergyAttributeCode => v >= 1 && v <= 11);
const entity = z.union([
  object({ faceDown: z.literal(true) }),
  object({
    print: PrintId,
    hp: n,
    maxHp: n,
    retreatCost: n.default(0),
    usedAbilityNames: z.string().min(1).array().optional(),
    energyUnits: energy.array().min(1).array(),
    attachmentEnergyUnits: n.array().default([]),
    statuses: z.enum(["sleep", "paralysis", "confusion", "poison", "burn"]).array(),
    conditions: object({
      poison: n.nullable(),
      burn: n.nullable(),
      exclusive: z.enum(["sleep", "paralysis", "confusion"]).nullable(),
    }),
    cannotAttack: bool.default(false),
    cannotRetreat: bool.default(false),
    weaknessRemoved: bool.default(false),
    weaknessOverride: object({ attribute: energy, factor: n }).nullable().default(null),
    roles: z
      .enum(["pokemon", "trainer", "basic_energy", "special_energy", "pokemon_tool", "stadium"])
      .array(),
    forms: PrintId.array().array(),
    attachments: PrintId.array(),
  }).transform(({ usedAbilityNames, ...entity }) =>
    usedAbilityNames === undefined ? entity : { ...entity, usedAbilityNames },
  ),
]);
const player = object({
  deck: n,
  handCount: n,
  hand: object({ ref: Id, print: PrintId }).array().nullable(),
  active: entity.nullable(),
  bench: entity.array(),
  prizes: bool.array(),
  faceUpPrizes: PrintId.nullable().array().default([]),
  discard: PrintId.array(),
  lostZone: PrintId.array(),
  attached: bool.default(false),
  retreated: bool.default(false),
  supporterUsed: bool,
  vstarUsed: bool,
  gxUsed: bool.default(false),
  stadiumPlayed: bool,
  stadiumUsed: bool.default(false),
  locks: object({ items: bool, tools: bool }).default({ items: false, tools: false }),
  personalTurns: n,
});
const publicRole = z.enum(["spectator", "public_replay"]);
export const ObserverRoleSchema: z.ZodType<BattleObserverRole, z.ZodTypeDef, unknown> = z.union([
  object({ role: z.literal("player"), seat }),
  object({ role: publicRole }),
]);
const role = z.enum(["player", "spectator", "public_replay"]);
export const ObserverViewSchema: z.ZodType<ObserverView, z.ZodTypeDef, unknown> = object({
  role,
  stadium: object({ print: PrintId, owner: seat, toolsSuppressed: bool.default(false) }).nullable(),
  choiceHolder: seat,
  firstPlayer: seat.nullable(),
  first: seat.nullable(),
  turn: n,
  current: seat.nullable(),
  window: z.enum([
    "S0",
    "S1",
    "S2",
    "S3",
    "S4",
    "S5",
    "S6",
    "T0",
    "T1",
    "M",
    "A1",
    "A2",
    "A3",
    "A4",
    "A5",
    "A6",
    "A7",
    "K",
    "H",
    "V",
    "Z",
    "C",
    "ended",
  ]),
  result: object({ winner, reason: z.enum(["ordinary", "deck_out"]) }).nullable(),
  players: object({ A: player, B: player }),
  prompt: PromptSchema.nullable(),
  promptMeta: object({
    sourcePrint: PrintId.optional(),
    orderSources: object({ print: PrintId, slot: n, abilityIndex: n.nullable() })
      .array()
      .optional(),
    prizeAction: z.enum(["reveal", "discard", "swap_deck_top"]).optional(),
    energyPrint: PrintId.optional(),
    targetSeat: seat.optional(),
    reason: Id.optional(),
    transferFrom: n.optional(),
    transferTo: n.optional(),
  })
    .transform(definedFields)
    .nullable()
    .default(null),
  viewing: PrintId.array().nullable(),
  provisionalCoins: bool.array().nullable(),
  signs: object({ round: n, A: sign, B: sign, winner: seat.nullable() }).array(),
  waiting: bool,
  staging: object({ seat, print: PrintId }).array(),
  events: event.array(),
  eventTurns: n.array().default([]),
  actions: ActionSchema.array(),
  observerVersion: n,
  mulligans: object({
    type: z.literal("mulligan"),
    seat,
    prints: PrintId.array(),
    mutual: bool,
  }).array(),
});
