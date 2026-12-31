import { z } from "zod";
import { Id, AvatarAttributeSchema, TrainerIdSchema } from "./auth.js";
import { FormatSchema } from "./deck.js";
export const FriendSchema = z.strictObject({
  trainerId: TrainerIdSchema,
  nickname: Id,
  avatar: AvatarAttributeSchema,
  online: z.boolean(),
});
export const FriendRequestSchema = z.strictObject({
  id: Id,
  from: TrainerIdSchema,
  to: TrainerIdSchema,
  status: z.enum(["pending", "accepted", "declined"]),
});
export const RoomCodeSchema = z.string().regex(/^\d{3}-\d{3}$/);
export const DuelInviteSchema = FriendRequestSchema.extend({
  roomCode: RoomCodeSchema,
  format: FormatSchema,
});
export const DeckShareSchema = z.strictObject({
  from: TrainerIdSchema,
  to: TrainerIdSchema,
  code: Id,
  name: Id,
  format: FormatSchema,
});
export const QueueJoinSchema = z.strictObject({ deckId: Id, format: FormatSchema });
export const QueueLeaveSchema = z.strictObject({});
export const QueueMatchedSchema = z.strictObject({
  matchId: Id,
  opponent: TrainerIdSchema,
  format: FormatSchema,
});
export const FriendRoomCreateSchema = QueueJoinSchema.extend({ spectators: z.boolean() });
export const FriendRoomJoinSchema = z.strictObject({ roomCode: RoomCodeSchema, deckId: Id });
export const SeatReadySchema = z.strictObject({
  roomCode: RoomCodeSchema,
  ready: z.boolean(),
  deckId: Id.optional(),
});
export const FriendRoomLeaveSchema = z.strictObject({ roomCode: RoomCodeSchema });
export const BattleJoinSchema = z.strictObject({ matchId: Id });
export const BattleConcedeSchema = z.strictObject({ matchId: Id });
export const SpectateJoinSchema = z.strictObject({ roomCode: RoomCodeSchema });
export const SpectateLeaveSchema = z.strictObject({
  matchId: Id.optional(),
  roomCode: RoomCodeSchema.optional(),
});
export const FriendRoomSchema = SpectateJoinSchema.extend({
  format: FormatSchema,
  ownDeckId: Id.optional(),
  host: TrainerIdSchema,
  guest: TrainerIdSchema.nullable(),
  ready: TrainerIdSchema.array().max(2),
  spectators: z.boolean().optional(),
  matchId: Id.nullable().optional(),
});
