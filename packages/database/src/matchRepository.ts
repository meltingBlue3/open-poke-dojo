import { and, eq, or, desc, asc, sql } from "drizzle-orm";
import type { DojoDatabase } from "./client.js";
import {
  type TerminalInput,
  matches,
  matchCommands,
  matchRuleEvents,
  matchPresentationEvents,
  matchResults,
} from "./schema.js";
export type MatchRow = typeof matches.$inferSelect;
type Tx = Parameters<Parameters<DojoDatabase["db"]["transaction"]>[0]>[0];
type Guard = { matchId: string; expectedCommitVersion: number; writerLease: string };
type Result = Omit<typeof matchResults.$inferInsert, "matchId">;
type Events = {
  ruleEvents: MatchRow["stateSnapshot"]["events"];
  presentationEvents: (typeof matchPresentationEvents.$inferInsert)[];
};
type Transition = Guard &
  Events &
  Pick<
    typeof matchCommands.$inferInsert,
    "seat" | "commandId" | "normalizedIntent" | "inputPayload" | "receipt"
  > &
  Pick<MatchRow, "stateSnapshot" | "timers"> & {
    terminalResult?: Result;
    beforeCommitHook?: () => unknown;
  };
const guard = (p: Guard) =>
  and(
    eq(matches.id, p.matchId),
    eq(matches.writerLease, p.writerLease),
    eq(matches.commitVersion, p.expectedCommitVersion),
    eq(matches.status, "active"),
  );
const participant = (id: string) => or(eq(matches.seatAUserId, id), eq(matches.seatBUserId, id));
const key = (id: string, seat: Transition["seat"], command: string) =>
  and(
    eq(matchCommands.matchId, id),
    eq(matchCommands.seat, seat),
    eq(matchCommands.commandId, command),
  );
async function append(tx: Tx, matchId: string, commitVersion: number, e: Events) {
  if (e.ruleEvents.length)
    await tx
      .insert(matchRuleEvents)
      .values(
        e.ruleEvents.map((event, eventIndex) => ({ matchId, commitVersion, eventIndex, event })),
      );
  if (e.presentationEvents.length)
    await tx.insert(matchPresentationEvents).values(e.presentationEvents);
}
export function matchRepository({ db }: DojoDatabase) {
  async function getMatchRecord(id: string) {
    return (await db.select().from(matches).where(eq(matches.id, id)))[0];
  }
  return {
    getMatchRecord,
    async createMatchRecord({
      match,
      canStart,
      ...events
    }: Events & { match: typeof matches.$inferInsert; canStart?: () => boolean }) {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(matches)
          .values(match)
          .onConflictDoNothing({ target: matches.creationKey })
          .returning();
        if (!row) {
          const [prior] = await tx
            .select()
            .from(matches)
            .where(eq(matches.creationKey, match.creationKey!));
          if (
            !prior ||
            prior.seatAUserId !== match.seatAUserId ||
            prior.seatBUserId !== (match.seatBUserId ?? null) ||
            prior.mode !== match.mode
          )
            throw Error("Creation conflict");
          return prior;
        }
        await append(tx, match.id, match.commitVersion, events);
        if (canStart && !canStart()) throw Error("Pairing cancelled");
        return row;
      });
    },
    listAllActiveMatches: () => db.select().from(matches).where(eq(matches.status, "active")),
    async activeRoom(code: string) {
      return (
        await db
          .select()
          .from(matches)
          .where(and(eq(matches.roomCode, code), eq(matches.status, "active")))
      )[0];
    },
    listActiveMatchesForUser: (id: string) =>
      db
        .select()
        .from(matches)
        .where(
          and(
            participant(id),
            or(eq(matches.status, "active"), eq(matches.status, "paused_unresolved")),
          ),
        ),
    async findCommandRecord(id: string, seat: Transition["seat"], command: string) {
      return (
        await db
          .select()
          .from(matchCommands)
          .where(key(id, seat, command))
      )[0];
    },
    async commitMatchTransition(p: Transition) {
      return db.transaction(async (tx) => {
        const {
          matchId,
          seat,
          commandId,
          normalizedIntent,
          stateSnapshot,
          timers,
          terminalResult,
          inputPayload,
          receipt,
          expectedCommitVersion: fromVersion,
        } = p;
        const [existing] = await tx
          .select()
          .from(matchCommands)
          .where(key(matchId, seat, commandId));
        if (existing)
          return existing.normalizedIntent === normalizedIntent
            ? ({ outcome: "idempotent_replay", existing } as const)
            : ({ outcome: "command_id_conflict" } as const);
        const toVersion = stateSnapshot.commitVersion;
        const updated = await tx
          .update(matches)
          .set({
            commitVersion: toVersion,
            stateSnapshot,
            timers,
            status: terminalResult ? "ended" : "active",
            updatedAt: sql`now()`,
            endedAt: terminalResult ? sql`now()` : null,
          })
          .where(guard(p))
          .returning();
        if (!updated.length) return { outcome: "version_conflict" } as const;
        if (toVersion !== fromVersion + 1 || stateSnapshot.config.matchId !== matchId)
          throw Error("Invalid transition");
        await tx.insert(matchCommands).values({
          matchId,
          seat,
          commandId,
          normalizedIntent,
          inputPayload,
          receipt,
          fromVersion,
          toVersion,
        });
        await append(tx, matchId, toVersion, p);
        if (terminalResult)
          await tx
            .insert(matchResults)
            .values({ ...terminalResult, matchId })
            .onConflictDoNothing();
        await p.beforeCommitHook?.();
        return { outcome: "committed" } as const;
      });
    },
    async pauseMatchOnUnresolved(p: Guard & { reason: string }) {
      return (
        (
          await db
            .update(matches)
            .set({ status: "paused_unresolved", pauseReason: p.reason, updatedAt: sql`now()` })
            .where(guard(p))
            .returning()
        ).length === 1
      );
    },
    async checkpointTimers(p: Guard & { timers: MatchRow["timers"] }) {
      const saved = await db
        .update(matches)
        .set({ timers: p.timers, updatedAt: sql`now()` })
        .where(guard(p))
        .returning();
      return saved.length === 1;
    },
    async claimWriterLease(id: string, writerLease: string) {
      return (
        await db
          .update(matches)
          .set({ writerLease })
          .where(and(eq(matches.id, id), eq(matches.status, "active")))
          .returning()
      )[0];
    },
    async commitTerminalOverride(
      p: Guard & {
        input: TerminalInput;
        normalizedIntent: string;
        stateSnapshot: MatchRow["stateSnapshot"];
        concededBy: string | null;
        timers: MatchRow["timers"];
        terminalResult: Result;
      },
    ) {
      return db.transaction(async (tx) => {
        const changed = await tx
          .update(matches)
          .set({
            status: "ended",
            commitVersion: p.expectedCommitVersion + 1,
            stateSnapshot: p.stateSnapshot,
            concededBy: p.concededBy,
            timers: p.timers,
            endedAt: sql`now()`,
            updatedAt: sql`now()`,
          })
          .where(guard(p))
          .returning();
        if (!changed.length) return false;
        await tx.insert(matchCommands).values({
          matchId: p.matchId,
          seat: p.input.actorSeat,
          commandId: p.input.commandId,
          normalizedIntent: p.normalizedIntent,
          fromVersion: p.expectedCommitVersion,
          toVersion: p.expectedCommitVersion + 1,
          inputPayload: p.input,
        });
        await tx
          .insert(matchResults)
          .values({ ...p.terminalResult, matchId: p.matchId })
          .onConflictDoNothing();
        return true;
      });
    },
    listMatchHistoryForUser: (id: string, limit = 50) =>
      db
        .select({ match: matches, result: matchResults })
        .from(matches)
        .innerJoin(matchResults, eq(matches.id, matchResults.matchId))
        .where(and(participant(id), eq(matches.status, "ended")))
        .orderBy(desc(matches.endedAt))
        .limit(limit),
    async getMatchReplay(id: string) {
      const match = await getMatchRecord(id);
      const [result] = await db.select().from(matchResults).where(eq(matchResults.matchId, id));
      const presentationEvents = await db
        .select()
        .from(matchPresentationEvents)
        .where(
          and(
            eq(matchPresentationEvents.matchId, id),
            eq(matchPresentationEvents.audience, "public"),
          ),
        )
        .orderBy(asc(matchPresentationEvents.id));
      const commands = await db
        .select()
        .from(matchCommands)
        .where(eq(matchCommands.matchId, id))
        .orderBy(asc(matchCommands.id));
      const ruleEvents = await db
        .select()
        .from(matchRuleEvents)
        .where(eq(matchRuleEvents.matchId, id))
        .orderBy(asc(matchRuleEvents.id));
      return { match, result, presentationEvents, commands, ruleEvents };
    },
  };
}
