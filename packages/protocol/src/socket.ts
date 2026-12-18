import type { z } from "zod";
import type * as social from "./social.js";
import type {
  BattleAck,
  BattleViewEnvelope,
  ClientCommandEnvelope,
  MatchResultSummary,
} from "./battle.js";
type Handler<T extends z.ZodTypeAny> = (data: z.infer<T>) => void;
export interface ClientToServerEvents {
  "queue:join": Handler<typeof social.QueueJoinSchema>;
  "queue:leave": Handler<typeof social.QueueLeaveSchema>;
  "room:create": Handler<typeof social.FriendRoomCreateSchema>;
  "room:join": Handler<typeof social.FriendRoomJoinSchema>;
  "room:ready": Handler<typeof social.SeatReadySchema>;
  "spectate:join": Handler<typeof social.SpectateJoinSchema>;
  "battle:command": (command: ClientCommandEnvelope) => void;
  "friend:request": Handler<typeof social.FriendRequestSchema>;
  "duel:invite": Handler<typeof social.DuelInviteSchema>;
  "deck:share": Handler<typeof social.DeckShareSchema>;
}
export interface ServerToClientEvents {
  "queue:matched": Handler<typeof social.QueueMatchedSchema>;
  "room:update": Handler<typeof social.FriendRoomSchema>;
  "battle:view": (view: BattleViewEnvelope) => void;
  "battle:ack": (ack: BattleAck) => void;
  "battle:result": (result: MatchResultSummary) => void;
  "friend:update": Handler<typeof social.FriendSchema>;
  "friend:request": Handler<typeof social.FriendRequestSchema>;
  "duel:invite": Handler<typeof social.DuelInviteSchema>;
  "deck:share": Handler<typeof social.DeckShareSchema>;
}
