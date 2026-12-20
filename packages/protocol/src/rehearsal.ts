import { z } from "zod";
import { TrainerIdSchema } from "./ids.js";
import {
  BattleViewEnvelopeSchema,
  ClientCommandEnvelopeSchema,
  MatchResultSummarySchema,
} from "./battle.js";
import { CatalogRefSchema, DeckRecordV2Schema, PublicCatalogSchema } from "./catalog.js";

export const RehearsalSessionSchema = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/u),
  trainerId: TrainerIdSchema,
});
const deck = z.strictObject({
  deckId: DeckRecordV2Schema.shape.id,
  deckRevision: DeckRecordV2Schema.shape.deckRevision,
});
export const MirrorStartSchema = z.strictObject({
  requestId: z.string().uuid(),
  ref: CatalogRefSchema,
  A: deck,
  B: deck,
  spectators: z.boolean(),
});
export type MirrorStart = z.infer<typeof MirrorStartSchema>;
const seat = z.enum(["A", "B"]);
export const MirrorViewQuerySchema = z.strictObject({ as: z.enum(["A", "B", "spectator"]) });
export const MirrorSubscriptionSchema = MirrorViewQuerySchema.extend({
  token: RehearsalSessionSchema.shape.token,
  protocolVersion: z.literal(2),
  matchId: z.string().uuid(),
});
export const MirrorCommandSchema = z.strictObject({ seat, command: ClientCommandEnvelopeSchema });
export const MirrorConcedeSchema = z.strictObject({ seat });
const status = z.enum(["active", "ended", "paused_unresolved"]);
export const MirrorMatchesSchema = z.array(
  z.strictObject({ matchId: z.string().uuid(), status, createdAt: z.string().datetime() }),
);
export const MirrorViewSchema = z
  .strictObject({
    catalog: PublicCatalogSchema,
    envelope: BattleViewEnvelopeSchema,
    status,
    result: MatchResultSummarySchema.optional(),
    eventTurns: z.array(z.number().int().nonnegative().safe()),
  })
  .refine(
    ({ catalog, envelope, status, result, eventTurns }) =>
      eventTurns.length === envelope.recentEvents.length &&
      eventTurns.every((t, i) => t <= envelope.view.turn && (i === 0 || t >= eventTurns[i - 1]!)) &&
      catalog.ref.mode === envelope.mode &&
      catalog.ref.format === envelope.format &&
      (status === "ended") === !!result &&
      (!result || result.matchId === envelope.matchId),
  );
export type MirrorView = z.infer<typeof MirrorViewSchema>;
export const MirrorReplaySchema = z.strictObject({
  catalog: PublicCatalogSchema,
  result: MatchResultSummarySchema,
});
