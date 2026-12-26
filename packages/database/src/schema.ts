import {
  pgTable,
  text,
  boolean,
  timestamp,
  jsonb,
  integer,
  serial,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  AdvanceInput,
  MatchConfig,
  MatchVersionManifest,
  MatchHotState,
  RuleEvent,
  SeatId,
} from "@open-poke-dojo/engine";
import type {
  DeckRecord,
  PublicCardFaces,
  TrainerProfile,
  MatchResultSummary,
  MatchMode,
  Format,
  BattleViewEnvelope,
} from "@open-poke-dojo/protocol";
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  isGuest: boolean("is_guest").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export const sessions = pgTable("sessions", {
  token: text("token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});
export const trainerProfiles = pgTable("trainer_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  trainerId: text("trainer_id").notNull().unique(),
  nickname: text("nickname").notNull(),
  avatar: text("avatar").$type<TrainerProfile["avatar"]>().notNull(),
  onboarded: boolean("onboarded").notNull().default(false),
  defaultDeckId: text("default_deck_id"),
  cosmetics: jsonb("cosmetics").$type<TrainerProfile["cosmetics"]>().notNull(),
  settings: jsonb("settings").$type<TrainerProfile["settings"]>().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export const decks = pgTable("decks", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  ownerTrainerId: text("owner_trainer_id").notNull(),
  catalogNamespace: text("catalog_namespace").notNull().default("verification"),
  contentVersion: text("content_version").notNull().default("verification"),
  revision: integer("revision").notNull().default(1),
  name: text("name").notNull(),
  format: text("format").$type<Format>().notNull(),
  accentHex: text("accent_hex").notNull(),
  cards: jsonb("cards").$type<DeckRecord["cards"]>().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export const friendships = pgTable(
  "friendships",
  {
    id: text("id").primaryKey(),
    userA: text("user_a").notNull(),
    userB: text("user_b").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("friendships_key").on(t.userA, t.userB)],
);
export const friendRequests = pgTable("friend_requests", {
  id: text("id").primaryKey(),
  fromTrainerId: text("from_trainer_id").notNull(),
  toTrainerId: text("to_trainer_id").notNull(),
  status: text("status").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export type TerminalInput = {
  actorSeat: SeatId | "system";
  commandId: string;
  payload: { type: "timeout" | "concede"; loser: SeatId | null };
};
export const matches = pgTable("matches", {
  id: text("id").primaryKey(),
  contentVersion: text("content_version").notNull(),
  contentDigest: text("content_digest").notNull(),
  openingSnapshot: jsonb("opening_snapshot")
    .$type<{
      config: MatchConfig;
      faces: PublicCardFaces;
      timerSeconds: number;
      intentDigest: string;
      checksum: string;
    }>()
    .notNull(),
  creationKey: text("creation_key").unique(),
  mode: text("mode").$type<MatchMode>().notNull(),
  format: text("format").$type<Format>().notNull(),
  roomCode: text("room_code"),
  allowSpectators: boolean("allow_spectators").notNull().default(true),
  seatAUserId: text("seat_a_user_id").notNull(),
  seatATrainerId: text("seat_a_trainer_id").notNull(),
  seatAName: text("seat_a_name").notNull(),
  seatADeckName: text("seat_a_deck_name").notNull(),
  seatBUserId: text("seat_b_user_id"),
  seatBTrainerId: text("seat_b_trainer_id").notNull(),
  seatBName: text("seat_b_name").notNull(),
  seatBDeckName: text("seat_b_deck_name").notNull(),
  aiDifficulty: text("ai_difficulty"),
  status: text("status").$type<"active" | "ended" | "paused_unresolved">().notNull(),
  pauseReason: text("pause_reason"),
  commitVersion: integer("commit_version").notNull(),
  writerLease: text("writer_lease").notNull(),
  versionManifest: jsonb("version_manifest").$type<MatchVersionManifest>().notNull(),
  stateSnapshot: jsonb("state_snapshot").$type<MatchHotState>().notNull(),
  timers: jsonb("timers")
    .$type<Record<SeatId, number> & { sealedDisplay?: Record<SeatId, number> }>()
    .notNull(),
  concededBy: text("conceded_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  endedAt: timestamp("ended_at"),
});
export const matchCommands = pgTable(
  "match_commands",
  {
    id: serial("id").primaryKey(),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    seat: text("seat").$type<SeatId | "system">().notNull(),
    commandId: text("command_id").notNull(),
    normalizedIntent: text("normalized_intent").notNull(),
    fromVersion: integer("from_version").notNull(),
    toVersion: integer("to_version").notNull(),
    inputPayload: jsonb("input_payload").$type<AdvanceInput | TerminalInput>().notNull(),
    receipt: jsonb("receipt"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("match_commands_key").on(t.matchId, t.seat, t.commandId)],
);
export const matchRuleEvents = pgTable("match_rule_events", {
  id: serial("id").primaryKey(),
  matchId: text("match_id")
    .notNull()
    .references(() => matches.id, { onDelete: "cascade" }),
  commitVersion: integer("commit_version").notNull(),
  eventIndex: integer("event_index").notNull(),
  event: jsonb("event").$type<RuleEvent>().notNull(),
});
export const matchPresentationEvents = pgTable("match_presentation_events", {
  id: serial("id").primaryKey(),
  matchId: text("match_id")
    .notNull()
    .references(() => matches.id, { onDelete: "cascade" }),
  commitVersion: integer("commit_version").notNull(),
  turn: integer("turn").notNull(),
  audience: text("audience").$type<SeatId | "public">().notNull(),
  event: jsonb("event").$type<BattleViewEnvelope["recentEvents"][number]>().notNull(),
});
export const matchResults = pgTable("match_results", {
  matchId: text("match_id")
    .primaryKey()
    .references(() => matches.id, { onDelete: "cascade" }),
  winner: text("winner").$type<MatchResultSummary["winner"]>().notNull(),
  reason: text("reason").notNull(),
  presentation: jsonb("summary")
    .$type<{ summary: MatchResultSummary; faces: PublicCardFaces }>()
    .notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
