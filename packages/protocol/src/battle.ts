import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import {
  readMatch,
  type MatchState,
  type ObserverView as ProjectedView,
  type CachedObserverViews,
  type MatchConfig,
  type AdvanceInput,
  type Action,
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

import { n, seat, winner, object } from "./battle-schema-common.js";
import {
  ActionSchema,
  ClientCommandEnvelopeSchema,
  PromptSchema,
  command,
} from "./battle-command-schema.js";
import { ObserverRoleSchema, ObserverViewSchema, event } from "./battle-view-schema.js";

export {
  ActionSchema,
  DecisionSchema,
  ClientCommandEnvelopeSchema,
  PromptSchema,
} from "./battle-command-schema.js";
export { ObserverRoleSchema, ObserverViewSchema } from "./battle-view-schema.js";

export const MatchModeSchema = z.enum([
  "online_matchmaking",
  "solo_mirror",
  "ai_practice",
  "friend_room",
]);
function validActionOpportunity(
  v: ObserverView,
  self: SeatId | null,
  legalActions: Action[],
  prompt: ObserverView["prompt"],
  actionToken: string | undefined,
) {
  return legalActions.length
    ? !!actionToken &&
        self !== null &&
        v.current === self &&
        v.window === "M" &&
        !v.waiting &&
        !prompt &&
        !v.result
    : actionToken === undefined;
}

function validPrivateView(v: ObserverView, self: SeatId | null, prompt: ObserverView["prompt"]) {
  return (
    (!prompt || (!v.waiting && prompt.seat === self)) &&
    (v.viewing === null ||
      (self === v.current && prompt?.kind === "resolve" && prompt.reason === "borrow")) &&
    (v.provisionalCoins === null ||
      (self === v.current && prompt?.kind === "resolve" && prompt.reason === "reroll")) &&
    (["A", "B"] as const).every((s) => (v.players[s].hand !== null) === (s === self)) &&
    validPromptMeta(v, self, prompt) &&
    (self !== null || (!v.actions.length && !v.viewing && !v.provisionalCoins))
  );
}

function validPromptMeta(v: ObserverView, self: SeatId | null, prompt: ObserverView["prompt"]) {
  const sources = v.promptMeta?.orderSources;
  if (sources) {
    if (
      !self ||
      v.window !== "Z" ||
      prompt?.kind !== "choose_order" ||
      prompt.candidates ||
      sources.length !== prompt.options.length
    )
      return false;
    const player = v.players[self];
    const hosts = [player.active, ...player.bench];
    if (
      !sources.every(({ slot, print, abilityIndex }, i) => {
        const host = hosts[slot];
        return (
          prompt.options[i] === i &&
          host &&
          "print" in host &&
          (abilityIndex === null ? host.attachments.includes(print) : host.print === print)
        );
      })
    )
      return false;
  }
  return (
    (v.promptMeta === null || Boolean(prompt)) &&
    (v.promptMeta?.energyPrint === undefined ||
      (prompt?.kind === "select_target" && prompt.reason === "attach_energy" && self === v.current))
  );
}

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
        validActionOpportunity(v, self, legalActions, prompt, actionToken) &&
        JSON.stringify(recentEvents) === JSON.stringify(v.events) &&
        validPrivateView(v, self, prompt) &&
        JSON.stringify(v.prompt) === JSON.stringify(prompt) &&
        JSON.stringify(v.actions) === JSON.stringify(legalActions)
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
    reason: z
      .enum([
        "prizes",
        "empty_board",
        "both_conditions",
        "simultaneous",
        "concede",
        "timeout",
        "deck_out",
        "ordinary",
      ])
      .optional(),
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
  scripts = state.behaviors ?? DEFAULT_RULE_SCRIPTS,
): BattleViewEnvelope {
  const projection = readMatch(state, observerRole, scripts);
  if (
    !("actions" in projection) ||
    (state.config.rules.format && state.config.rules.format !== format)
  )
    throw Error("invalid projection");
  return envelope(state.config.matchId, projection, observerRole, mode, issueToken, format, timers);
}

// Select a previously projected view only by the authenticated role. The same strict
// envelope schema also validates hands, prompts and actions against that role.
export function buildCachedBattleViewEnvelope(
  cache: CachedObserverViews,
  config: MatchConfig,
  observerRole: BattleObserverRole,
  mode: MatchMode,
  issueToken: (matchId: string, seat: SeatId, observerVersion: number) => string,
  format = config.rules.format ?? "standard",
  timers?: { A: number; B: number },
) {
  if (config.rules.format && config.rules.format !== format) throw Error("invalid format");
  const key = observerRole.role === "player" ? observerRole.seat : observerRole.role;
  return envelope(config.matchId, cache[key], observerRole, mode, issueToken, format, timers);
}
function envelope(
  matchId: string,
  view: ProjectedView,
  observerRole: BattleObserverRole,
  mode: MatchMode,
  issueToken: (matchId: string, seat: SeatId, observerVersion: number) => string,
  format: BattleViewEnvelope["format"],
  timers?: { A: number; B: number },
): BattleViewEnvelope {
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
