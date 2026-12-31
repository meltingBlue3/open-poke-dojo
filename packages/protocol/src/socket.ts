import type { PublicCardFaces } from "./catalog.js";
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
  "room:deck": Handler<typeof social.FriendRoomJoinSchema>;
  "room:join": Handler<typeof social.FriendRoomJoinSchema>;
  "room:leave": Handler<typeof social.FriendRoomLeaveSchema>;
  "room:ready": Handler<typeof social.SeatReadySchema>;
  "spectate:join": Handler<typeof social.SpectateJoinSchema>;
  "spectate:leave": Handler<typeof social.SpectateLeaveSchema>;
  "battle:join": Handler<typeof social.BattleJoinSchema>;
  "battle:concede": Handler<typeof social.BattleConcedeSchema>;
  "battle:command": (command: ClientCommandEnvelope, ack?: (reply: BattleAck) => void) => void;
  "friend:request": Handler<typeof social.FriendRequestSchema>;
  "duel:invite": Handler<typeof social.DuelInviteSchema>;
  "deck:share": Handler<typeof social.DeckShareSchema>;
}
export interface ServerToClientEvents {
  "queue:matched": Handler<typeof social.QueueMatchedSchema>;
  "room:update": Handler<typeof social.FriendRoomSchema>;
  "battle:changed": (notice: { matchId: string; seat: "A" | "B" }) => void;
  "battle:view": (view: BattleViewEnvelope, faces: PublicCardFaces) => void;
  "battle:ack": (ack: BattleAck) => void;
  "battle:result": (result: MatchResultSummary, faces: PublicCardFaces) => void;
  "battle:error": (payload: { code: string; message: string; matchId?: string }) => void;
  "friend:update": Handler<typeof social.FriendSchema>;
  "friend:request": Handler<typeof social.FriendRequestSchema>;
  "duel:invite": Handler<typeof social.DuelInviteSchema>;
  "deck:share": Handler<typeof social.DeckShareSchema>;
}
