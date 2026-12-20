import {
  pgTable,
  text,
  boolean,
  integer,
  uuid,
  jsonb,
  timestamp,
  unique,
  primaryKey,
} from "drizzle-orm/pg-core";
import type { Channel, ReleaseAction, Realm } from "./authority.js";

export interface ReleaseScope extends Omit<Channel, "mode"> {
  modes: Channel["mode"][];
  effectiveFrom: string;
  effectiveUntil: string | null;
}
export interface Pointer extends Channel {
  epoch: number;
  decisionDigest: string | null;
}
export interface Change {
  before: Pointer;
  after: Pointer;
}
export interface ReleaseReceipt {
  schemaVersion: 1;
  registryId: string;
  realm: Realm;
  operationId: string;
  requestDigest: string;
  recordedAt: string;
  action: ReleaseAction;
  candidateDigest: string;
  evidenceDigest: string;
  decisionDigest: string | null;
  changes: Change[];
}

export const contentCandidates = pgTable(
  "content_candidates",
  {
    candidateDigest: text("candidate_digest").primaryKey(),
    series: text("series").notNull(),
    revision: text("revision").notNull(),
    predecessorRevision: text("predecessor_revision"),
    predecessorDigest: text("predecessor_digest"),
    scope: jsonb("scope").$type<ReleaseScope>().notNull(),
    sourceBatchId: text("source_batch_id").notNull(),
    ledgerDigest: text("ledger_digest").notNull(),
    executionDigest: text("execution_digest").notNull(),
    planDigest: text("plan_digest").notNull(),
    descriptor: text("descriptor").notNull(),
    execution: text("execution").notNull(),
    plan: text("plan").notNull(),
  },
  (t) => [unique().on(t.series, t.revision)],
);
export const contentEvidence = pgTable(
  "content_evidence",
  {
    evidenceDigest: text("evidence_digest").primaryKey(),
    candidateDigest: text("candidate_digest").notNull(),
    planDigest: text("plan_digest").notNull(),
    evidence: text("evidence").notNull(),
    archiveDigest: text("archive_digest").notNull(),
  },
  (t) => [unique().on(t.candidateDigest, t.evidenceDigest)],
);
export const contentChannels = pgTable(
  "content_channels",
  {
    region: text("region").$type<Channel["region"]>().notNull(),
    language: text("language").$type<Channel["language"]>().notNull(),
    format: text("format").$type<Channel["format"]>().notNull(),
    mode: text("mode").$type<Channel["mode"]>().notNull(),
    epoch: integer("epoch").notNull().default(0),
    decisionDigest: text("decision_digest"),
    lastEvent: text("last_event"),
  },
  (t) => [primaryKey({ columns: [t.region, t.language, t.format, t.mode] })],
);
export const contentReleaseEvents = pgTable("content_release_events", {
  operationId: text("operation_id").primaryKey(),
  registryId: uuid("registry_id").notNull(),
  action: text("action").$type<ReleaseAction>().notNull(),
  requestDigest: text("request_digest").notNull(),
  request: text("request").notNull(),
  signature: text("signature").notNull(),
  keyId: text("key_id").notNull(),
  principal: text("principal").notNull(),
  reason: text("reason").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "string" }).notNull(),
  result: jsonb("result").$type<ReleaseReceipt>().notNull(),
});
export type RegisteredMaterial = typeof contentCandidates.$inferSelect &
  typeof contentEvidence.$inferSelect;

export const contentDecisions = pgTable("content_decisions", {
  decisionDigest: text("decision_digest").primaryKey(),
  candidateDigest: text("candidate_digest").notNull(),
  evidenceDigest: text("evidence_digest").notNull(),
  operationId: text("operation_id").notNull().unique(),
  predecessorDecision: text("predecessor_decision"),
  action: text("action").$type<"approve" | "reject">().notNull(),
  authority: text("authority").notNull(),
  decidedAt: timestamp("decided_at", { withTimezone: true, mode: "string" }).notNull(),
  decision: text("decision").notNull(),
});
export const contentAuthorizations = pgTable("content_authorizations", {
  decisionDigest: text("decision_digest").primaryKey(),
  authorized: boolean("authorized").notNull().default(true),
  generation: integer("generation").notNull().default(1),
  lastEvent: text("last_event").notNull(),
});

export const contentNotifications = pgTable(
  "content_notifications",
  {
    operationId: text("operation_id").notNull(),
    recipient: text("recipient").notNull(),
    attempts: integer("attempts").notNull().default(0),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.operationId, t.recipient] })],
);
