import { and, eq, or, desc, sql } from "drizzle-orm";
import type { DojoDatabase } from "./client.js";
import { matches, matchCommands, matchResults, type TerminalInput } from "./schema.js";
import {
  type MatchRow,
  type MatchGuard,
  type MatchEvents,
  type MatchTerminalResult,
  type MatchTransition,
  matchFilters,
  key,
  participant,
  updatedOne,
} from "./matchRepository-shared.js";
import {
  createMatchRecord,
  commitMatchTransition,
  commitTerminalOverride,
  getMatchReplay,
} from "./matchRepository-transactions.js";
export {
  appendMatchEvents,
  type MatchRow,
  type MatchGuard,
  type MatchEvents,
  type MatchTransition,
  type MatchTerminalResult,
  type MatchTransaction,
} from "./matchRepository-shared.js";
// Public lists and routing checks must never load either private snapshot.
const summary = {
  id: matches.id,
  contentVersion: matches.contentVersion,
  mode: matches.mode,
  format: matches.format,
  roomCode: matches.roomCode,
  status: matches.status,
  allowSpectators: matches.allowSpectators,
  seatAUserId: matches.seatAUserId,
  seatBUserId: matches.seatBUserId,
  seatATrainerId: matches.seatATrainerId,
  seatBTrainerId: matches.seatBTrainerId,
  seatAName: matches.seatAName,
  seatBName: matches.seatBName,
  seatADeckName: matches.seatADeckName,
  seatBDeckName: matches.seatBDeckName,
  createdAt: matches.createdAt,
  endedAt: matches.endedAt,
};
export type MatchSummary = Pick<MatchRow, keyof typeof summary>;
export type MatchCommandRow = typeof matchCommands.$inferSelect;
export type MatchHead = Pick<MatchRow, "id" | "commitVersion" | "status" | "writerLease">;
export type MatchReplayData = Awaited<ReturnType<typeof getMatchReplay>>;
export interface MatchRepository {
  getMatchRecord(id: string): Promise<MatchRow | undefined>;
  getHead(id: string): Promise<MatchHead | undefined>;
  getSummary(id: string): Promise<MatchSummary | undefined>;
  findCreation(creationKey: string, intentDigest: string): Promise<string | undefined>;
  createMatchRecord(
    params: MatchEvents & {
      match: typeof matches.$inferInsert;
      canStart?: () => boolean;
      participants: { id: string; owner: string; revision: number; namespace: string }[];
    },
  ): Promise<MatchRow>;
  listAllActiveMatches(): Promise<{ id: string }[]>;
  activeRoom(code: string): Promise<MatchSummary | undefined>;
  listActiveMatchesForUser(id: string): Promise<MatchSummary[]>;
  findCommandRecord(
    id: string,
    seat: MatchTransition["seat"],
    command: string,
  ): Promise<MatchCommandRow | undefined>;
  commitMatchTransition(
    p: MatchTransition,
  ): Promise<
    | { outcome: "committed" }
    | { outcome: "version_conflict" }
    | { outcome: "command_id_conflict" }
    | { outcome: "idempotent_replay"; existing: MatchCommandRow }
  >;
  pauseMatchOnUnresolved(p: MatchGuard & { reason: string }): Promise<boolean>;
  checkpointTimers(p: MatchGuard & { timers: MatchRow["timers"] }): Promise<boolean>;
  claimWriterLease(id: string, writerLease: string): Promise<MatchRow | undefined>;
  commitTerminalOverride(
    p: MatchGuard & {
      input: TerminalInput;
      normalizedIntent: string;
      stateSnapshot: MatchRow["stateSnapshot"];
      concededBy: string | null;
      timers: MatchRow["timers"];
      terminalResult: MatchTerminalResult;
    },
  ): Promise<boolean>;
  listMatchHistoryForUser(
    id: string,
    limit?: number,
  ): Promise<
    {
      match: MatchSummary;
      result: (typeof matchResults.$inferSelect)["presentation"];
      reason: string;
    }[]
  >;
  resumeVerified(p: MatchGuard): Promise<MatchRow | undefined>;
  getMatchReplay(id: string): Promise<MatchReplayData>;
}
export function matchRepository({ db }: DojoDatabase, verification = true): MatchRepository {
  const { scope, byId, scopedGuard } = matchFilters(verification);
  const context = { db, scope, byId, scopedGuard };
  async function getMatchRecord(id: string) {
    return (await db.select().from(matches).where(byId(id)))[0];
  }
  return {
    getMatchRecord,
    async getHead(id: string) {
      return (
        await db
          .select({
            id: matches.id,
            commitVersion: matches.commitVersion,
            status: matches.status,
            writerLease: matches.writerLease,
          })
          .from(matches)
          .where(byId(id))
      )[0];
    },
    async getSummary(id: string) {
      return (await db.select(summary).from(matches).where(byId(id)))[0];
    },
    async findCreation(creationKey: string, intentDigest: string) {
      const [row] = await db
        .select({
          id: matches.id,
          intent: sql<string>`${matches.openingSnapshot}->>'intentDigest'`,
        })
        .from(matches)
        .where(and(scope, eq(matches.creationKey, creationKey)));
      if (row && row.intent !== intentDigest) throw Error("START_CONFLICT");
      return row?.id;
    },
    createMatchRecord: createMatchRecord.bind(null, context),
    ...activeQueries(context),
    commitMatchTransition: commitMatchTransition.bind(null, context),
    async pauseMatchOnUnresolved(p: MatchGuard & { reason: string }) {
      return updatedOne(
        await db
          .update(matches)
          .set({ status: "paused_unresolved", pauseReason: p.reason, updatedAt: sql`now()` })
          .where(scopedGuard(p)),
      );
    },
    async checkpointTimers(p: MatchGuard & { timers: MatchRow["timers"] }) {
      const saved = await db
        .update(matches)
        .set({ timers: p.timers, updatedAt: sql`now()` })
        .where(scopedGuard(p));
      return updatedOne(saved);
    },
    async claimWriterLease(id: string, writerLease: string) {
      return (
        await db
          .update(matches)
          .set({ writerLease })
          .where(and(byId(id), eq(matches.status, "active")))
          .returning()
      )[0];
    },
    commitTerminalOverride: commitTerminalOverride.bind(null, context),
    ...historyQueries(context),
    getMatchReplay: getMatchReplay.bind(null, context),
  };
}

function activeQueries({
  db,
  scope,
  byId,
}: { db: DojoDatabase["db"] } & ReturnType<typeof matchFilters>) {
  return {
    listAllActiveMatches: () =>
      db
        .select({ id: matches.id })
        .from(matches)
        .where(and(scope, eq(matches.status, "active"))),
    async activeRoom(code: string) {
      return (
        await db
          .select(summary)
          .from(matches)
          .where(and(scope, eq(matches.roomCode, code), eq(matches.status, "active")))
      )[0];
    },
    listActiveMatchesForUser: (id: string) =>
      db
        .select(summary)
        .from(matches)
        .where(
          and(
            scope,
            participant(id),
            or(eq(matches.status, "active"), eq(matches.status, "paused_unresolved")),
          ),
        ),
    async findCommandRecord(id: string, seat: MatchTransition["seat"], command: string) {
      return (
        await db
          .select()
          .from(matchCommands)
          .where(and(key(id, seat, command), sql`exists (select 1 from matches where ${byId(id)})`))
      )[0];
    },
  };
}

function historyQueries({
  db,
  scope,
  byId,
}: { db: DojoDatabase["db"] } & ReturnType<typeof matchFilters>) {
  return {
    listMatchHistoryForUser: (id: string, limit = 50) =>
      db
        .select({
          match: summary,
          result: matchResults.presentation,
          reason: matchResults.reason,
        })
        .from(matches)
        .innerJoin(matchResults, eq(matches.id, matchResults.matchId))
        .where(and(scope, participant(id), eq(matches.status, "ended")))
        .orderBy(desc(matches.endedAt))
        .limit(limit),
    async resumeVerified(p: MatchGuard) {
      return (
        await db
          .update(matches)
          .set({ status: "active", pauseReason: null, updatedAt: sql`now()` })
          .where(
            and(
              byId(p.matchId),
              eq(matches.status, "paused_unresolved"),
              eq(matches.pauseReason, "invalid_snapshot"),
              eq(matches.writerLease, p.writerLease),
              eq(matches.commitVersion, p.expectedCommitVersion),
            ),
          )
          .returning()
      )[0];
    },
  };
}
