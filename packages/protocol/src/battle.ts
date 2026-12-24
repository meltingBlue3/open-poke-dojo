import {
  readMatch,
  type MatchState,
  type EnergyAttributeCode,
  type AdvanceInput,
  type Action,
  type Decision,
  type PlayerPrompt,
  type SeatId,
} from "@open-poke-dojo/engine";
import { z } from "zod";
import { Id } from "./ids.js";
import { FormatSchema, PrintId } from "./deck.js";
import type {
  BattleAck,
  BattleObserverRole,
  BattleViewEnvelope,
  ClientCommandEnvelope,
  MatchMode,
  MatchResultSummary,
  ObserverView,
  ProjectedEvent,
  ReplayTurnSummary,
} from "./battle-types.js";

export type {
  BattleAck,
  BattleObserverRole,
  BattleViewEnvelope,
  ClientCommandEnvelope,
  MatchMode,
  MatchResultSummary,
  ObserverView,
  ProjectedEntity,
  ProjectedEvent,
  ProjectedPlayer,
  PromptMeta,
  ReplayTurnSummary,
} from "./battle-types.js";

type ProjectedView = Extract<ReturnType<typeof readMatch>, { actions: Action[] }>;

export const MatchModeSchema = z.enum([
  "online_matchmaking",
  "solo_mirror",
  "ai_practice",
  "friend_room",
]);
const n = z.number().int().nonnegative().safe(),
  seat = z.enum(["A", "B"]),
  sign = z.enum(["rock", "paper", "scissors"]),
  winner = z.enum(["A", "B", "draw"]);
const object = z.strictObject;
const action = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  object({ kind: z.literal(kind), ...shape });
export const ActionSchema: z.ZodType<Action, z.ZodTypeDef, unknown> = z
  .union([
    action("attach_batch", { cards: Id.array().min(1), target: n }),
    action("embrace", { index: n, target: n }),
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
const command = { matchId: Id, commandId: Id };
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
const bool = z.boolean();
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
  kind: p.kind,
  seat: p.seat,
  generation: p.generation,
  max: p.max,
  options: p.options,
  ...(p.min === undefined ? {} : { min: p.min }),
  ...(p.exact === undefined ? {} : { exact: p.exact }),
  ...(p.targetSeat === undefined ? {} : { targetSeat: p.targetSeat }),
  ...(p.maxPerTarget === undefined ? {} : { maxPerTarget: p.maxPerTarget }),
  ...(p.fixedPerTarget === undefined ? {} : { fixedPerTarget: p.fixedPerTarget }),
  ...(p.reason === undefined ? {} : { reason: p.reason }),
  ...(p.attackNames === undefined ? {} : { attackNames: p.attackNames }),
  ...(p.benchOptions === undefined ? {} : { benchOptions: p.benchOptions }),
  ...(p.canDecline === undefined ? {} : { canDecline: p.canDecline }),
  ...(p.overflow === undefined ? {} : { overflow: p.overflow }),
  ...(p.allowZero === undefined ? {} : { allowZero: p.allowZero }),
  ...(p.uniqueEntities === undefined ? {} : { uniqueEntities: p.uniqueEntities }),
  ...(p.zone === undefined ? {} : { zone: p.zone }),
  ...(p.requiredUnits === undefined ? {} : { requiredUnits: p.requiredUnits }),
  ...(p.requiredCardGroup === undefined ? {} : { requiredCardGroup: p.requiredCardGroup }),
  ...(p.filterDesc === undefined ? {} : { filterDesc: p.filterDesc }),
  ...(p.targetBench === undefined ? {} : { targetBench: p.targetBench }),
  ...(p.candidates === undefined ? {} : { candidates: p.candidates }),
  ...(p.total === undefined ? {} : { total: p.total }),
}));
const event: z.ZodType<ProjectedEvent, z.ZodTypeDef, unknown> = z.union([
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
    weaknessOverride: object({ attribute: energy, factor: n }).nullable().default(null),
    roles: z
      .enum(["pokemon", "trainer", "basic_energy", "special_energy", "pokemon_tool", "stadium"])
      .array(),
    forms: PrintId.array().array(),
    attachments: PrintId.array(),
  }),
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
    energyPrint: PrintId.optional(),
    targetSeat: seat.optional(),
    reason: Id.optional(),
    transferFrom: n.optional(),
    transferTo: n.optional(),
  })
    .transform((m) => ({
      ...(m.sourcePrint === undefined ? {} : { sourcePrint: m.sourcePrint }),
      ...(m.energyPrint === undefined ? {} : { energyPrint: m.energyPrint }),
      ...(m.targetSeat === undefined ? {} : { targetSeat: m.targetSeat }),
      ...(m.reason === undefined ? {} : { reason: m.reason }),
      ...(m.transferFrom === undefined ? {} : { transferFrom: m.transferFrom }),
      ...(m.transferTo === undefined ? {} : { transferTo: m.transferTo }),
    }))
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
export const BattleViewEnvelopeSchema: z.ZodType<BattleViewEnvelope, z.ZodTypeDef, unknown> =
  object({
    matchId: Id,
    mode: MatchModeSchema,
    format: FormatSchema,
    observerRole: ObserverRoleSchema,
    // Supply only to the acting seat. A sealed decision uses prompt.generation.
    actionToken: Id.optional(),
    observerVersion: n,
    view: ObserverViewSchema,
    legalActions: ActionSchema.array(),
    prompt: PromptSchema.nullable(),
    recentEvents: event.array(),
    timers: object({ A: n, B: n }).optional(),
  }).refine(
    ({
      actionToken,
      recentEvents,
      observerRole: o,
      observerVersion,
      view: v,
      legalActions,
      prompt,
    }) => {
      const self = o.role === "player" ? o.seat : null;
      return (
        v.role === o.role &&
        observerVersion === v.observerVersion &&
        (legalActions.length
          ? !!actionToken &&
            self !== null &&
            v.current === self &&
            v.window === "M" &&
            !v.waiting &&
            !prompt &&
            !v.result
          : actionToken === undefined) &&
        JSON.stringify(recentEvents) === JSON.stringify(v.events) &&
        (!prompt || !v.waiting) &&
        (v.viewing === null ||
          (self === v.current && prompt?.kind === "resolve" && prompt.reason === "borrow")) &&
        (v.provisionalCoins === null ||
          (self === v.current && prompt?.kind === "resolve" && prompt.reason === "reroll")) &&
        (["A", "B"] as const).every((s) => (v.players[s].hand !== null) === (s === self)) &&
        (!prompt || prompt.seat === self) &&
        (v.promptMeta === null || Boolean(prompt)) &&
        (v.promptMeta?.energyPrint === undefined ||
          (prompt?.kind === "select_target" &&
            prompt.reason === "attach_energy" &&
            self === v.current)) &&
        JSON.stringify(v.prompt) === JSON.stringify(prompt) &&
        JSON.stringify(v.actions) === JSON.stringify(legalActions) &&
        (self !== null || (!legalActions.length && !v.viewing && !v.provisionalCoins))
      );
    },
  );
export const BattleAckSchema: z.ZodType<BattleAck, z.ZodTypeDef, unknown> = object({
  ...command,
  status: z.enum([
    "accepted",
    "idempotent_replay",
    "rejected",
    "stale",
    "command_id_conflict",
    "unresolved_ruling",
  ]),
  actionToken: Id.optional(),
});
export const ReplayTurnSummarySchema: z.ZodType<ReplayTurnSummary, z.ZodTypeDef, unknown> = object({
  turn: n,
  seat,
  events: event.array(),
});
export const MatchResultSummarySchema: z.ZodType<MatchResultSummary, z.ZodTypeDef, unknown> =
  object({
    matchId: Id,
    winner,
    prizeScore: object({ A: n.max(6), B: n.max(6) }),
    stats: object({ totalDamage: n, knockouts: n, supportersPlayed: n, evolutions: n }),
    keyCardPrintIds: PrintId.array().max(3),
    timeline: ReplayTurnSummarySchema.array(),
  });

export function toEngineAdvanceInput(
  envelope: ClientCommandEnvelope,
  resolvedActorSeat: SeatId,
  resolvedCommitVersion: number,
): AdvanceInput {
  const parsed = ClientCommandEnvelopeSchema.parse(envelope);
  const base = { actorSeat: resolvedActorSeat, commandId: parsed.commandId };
  return "actionToken" in parsed
    ? { ...base, payload: parsed.payload, expectedCommitVersion: resolvedCommitVersion }
    : {
        ...base,
        payload: parsed.payload,
        expectedPromptGeneration: parsed.expectedPromptGeneration,
      };
}
export function fromEngineObserverView(view: ProjectedView): ObserverView {
  return ObserverViewSchema.parse(view) satisfies ProjectedView;
}
// The coordinator authenticates observerRole and binds an opaque token to this
// match, seat and action opportunity. Never derive the token from a commit count.
export function buildBattleViewEnvelope(
  state: MatchState,
  observerRole: BattleObserverRole,
  mode: MatchMode,
  issueToken: (matchId: string, seat: SeatId, observerVersion: number) => string,
  format = state.config.rules.format ?? "standard",
  timers?: { A: number; B: number },
): BattleViewEnvelope {
  const projection = readMatch(state, observerRole);
  if (
    !("actions" in projection) ||
    (state.config.rules.format && state.config.rules.format !== format)
  )
    throw Error("invalid projection");
  const view = fromEngineObserverView(projection),
    { matchId } = state.config;
  return BattleViewEnvelopeSchema.parse({
    matchId,
    mode,
    format,
    observerRole,
    observerVersion: view.observerVersion,
    view,
    legalActions: view.actions,
    prompt: view.prompt,
    recentEvents: view.events,
    ...(timers ? { timers } : {}),
    ...(observerRole.role === "player" && view.actions.length
      ? { actionToken: issueToken(matchId, observerRole.seat, view.observerVersion) }
      : {}),
  });
}
