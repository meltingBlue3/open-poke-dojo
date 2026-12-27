import {
  pgTable,
  text,
  boolean,
  timestamp,
  jsonb,
  integer,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { DeckRecord, TrainerProfile, Format } from "@open-poke-dojo/protocol";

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
