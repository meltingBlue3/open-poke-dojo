import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { Seed, SeatId } from "@open-poke-dojo/engine";
import type { CatalogRef, DeckRecord } from "@open-poke-dojo/protocol";
import type { Channel, Registry } from "../release/authority.js";
import type { SelectionPin } from "../release/reader.js";

export interface DeckRef {
  userId: string;
  deckId: string;
  revision: number;
}
export interface StartIntent extends Registry, Channel {
  expectedCatalog?: CatalogRef;
  creator: string;
  A: DeckRef;
  B: DeckRef;
  spectators: boolean;
  difficulty: "beginner" | "tactical" | null;
  roomCode: string | null;
}
export type FrozenDeck = DeckRef & {
  catalogNamespace: string;
  cards: DeckRecord["cards"];
  name: string;
  trainerId: string;
  nickname: string;
};
export interface FrozenStart {
  pin: SelectionPin;
  checkedAt: string;
  decks: Record<SeatId, FrozenDeck>;
  timerSeconds: number;
}
export interface InitialMaterial {
  matchId: string;
  seed: Seed;
}
export type StartFailure = "START_STALE" | "PAIR_UNAVAILABLE" | "START_CANCELLED";
export const matchStartRequests = pgTable("match_start_requests", {
  creationKey: text("creation_key").primaryKey(),
  intentDigest: text("intent_digest").notNull(),
  intent: jsonb("intent").$type<StartIntent>().notNull(),
  frozen: jsonb("frozen").$type<FrozenStart>(),
  initial: jsonb("initial").$type<InitialMaterial>(),
  status: text("status").$type<"pending" | "created" | "terminated">().notNull(),
  failure: text("failure").$type<StartFailure>(),
  matchId: text("match_id").unique(),
});
export type StartRecord = typeof matchStartRequests.$inferSelect;
export type StartKey = Pick<StartRecord, "creationKey" | "intentDigest" | "intent">;
export const matchContentBindings = pgTable("match_content_bindings", {
  matchId: text("match_id").primaryKey(),
  creationKey: text("creation_key").notNull().unique(),
  decisionDigest: text("decision_digest").notNull(),
  candidateDigest: text("candidate_digest").notNull(),
  activationId: text("activation_id").notNull(),
  epoch: integer("epoch").notNull(),
  admittedAt: timestamp("admitted_at", { withTimezone: true }).notNull(),
  bindingDigest: text("binding_digest").notNull(),
  material: jsonb("material").$type<Record<string, unknown>>().notNull(),
});
export type OpeningBinding = typeof matchContentBindings.$inferSelect;
