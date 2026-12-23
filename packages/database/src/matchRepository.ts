import { and, eq, or, desc, asc, ne, sql } from "drizzle-orm";
import type { DojoDatabase } from "./client.js";
import {
  type TerminalInput,
  matches,
  decks,
  matchCommands,
  matchRuleEvents,
  matchPresentationEvents,
  matchResults,
} from "./schema.js";
export type MatchRow = typeof matches.$inferSelect;
type Tx = Parameters<Parameters<DojoDatabase["db"]["transaction"]>[0]>[0];
type Guard = { matchId: string; expectedCommitVersion: number; writerLease: string };
type Result = Pick<typeof matchResults.$inferInsert, "winner" | "reason"> &
  (typeof matchResults.$inferInsert)["presentation"];
function storedResult(matchId: string, { winner, reason, summary, faces }: Result) {
  return { matchId, winner, reason, presentation: { summary, faces } };
}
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
// pg and PGlite report affected rows under different names. No RETURNING * on a tick.
function updatedOne(result: { rowCount: number | null } | { affectedRows?: number }) {
  return ("rowCount" in result ? result.rowCount : result.affectedRows) === 1;
}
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
export async function appendMatchEvents(tx: Tx, matchId: string, commitVersion: number, e: Events) {
  if (e.ruleEvents.length)
    await tx
      .insert(matchRuleEvents)
      .values(
        e.ruleEvents.map((event, eventIndex) => ({ matchId, commitVersion, eventIndex, event })),
      );
  if (e.presentationEvents.length)
    await tx.insert(matchPresentationEvents).values(e.presentationEvents);
}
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
export function matchRepository({ db }: DojoDatabase, verification = true) {
  const scope = (verification ? eq : ne)(matches.contentVersion, "verification");
  const byId = (id: string) => and(scope, eq(matches.id, id));
  const scopedGuard = (p: Guard) => and(scope, guard(p));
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
    async createMatchRecord({
      match,
      canStart,
      participants,
      ...events
    }: Events & {
      match: typeof matches.$inferInsert;
      canStart?: () => boolean;
      participants: { id: string; owner: string; revision: number; namespace: string }[];
    }) {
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
            .where(and(scope, eq(matches.creationKey, match.creationKey!)));
          if (
            !prior ||
            prior.seatAUserId !== match.seatAUserId ||
            prior.seatBUserId !== (match.seatBUserId ?? null) ||
            prior.mode !== match.mode
          )
            throw Error("START_CONFLICT");
          if (prior.openingSnapshot.intentDigest !== match.openingSnapshot.intentDigest)
            throw Error("START_CONFLICT");
          return prior;
        }
        for (const p of participants) {
          const [current] = await tx
            .select({ id: decks.id })
            .from(decks)
            .where(
              and(
                eq(decks.id, p.id),
                eq(decks.ownerUserId, p.owner),
                eq(decks.revision, p.revision),
                eq(decks.catalogNamespace, p.namespace),
                eq(decks.contentVersion, match.contentVersion),
              ),
            )
            .for("share");
          if (!current) throw Error("DECK_CHANGED");
        }
        await appendMatchEvents(tx, match.id, match.commitVersion, events);
        if (canStart && !canStart()) throw Error("Pairing cancelled");
        return row;
      });
    },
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
    async findCommandRecord(id: string, seat: Transition["seat"], command: string) {
      return (
        await db
          .select()
          .from(matchCommands)
          .where(and(key(id, seat, command), sql`exists (select 1 from matches where ${byId(id)})`))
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
          .where(
            and(
              key(matchId, seat, commandId),
              sql`exists (select 1 from matches where ${byId(matchId)})`,
            ),
          );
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
          .where(scopedGuard(p));
        if (!updatedOne(updated)) return { outcome: "version_conflict" } as const;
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
        await appendMatchEvents(tx, matchId, toVersion, p);
        if (terminalResult)
          await tx
            .insert(matchResults)
            .values(storedResult(matchId, terminalResult))
            .onConflictDoNothing();
        await p.beforeCommitHook?.();
        return { outcome: "committed" } as const;
      });
    },
    async pauseMatchOnUnresolved(p: Guard & { reason: string }) {
      return updatedOne(
        await db
          .update(matches)
          .set({ status: "paused_unresolved", pauseReason: p.reason, updatedAt: sql`now()` })
          .where(scopedGuard(p)),
      );
    },
    async checkpointTimers(p: Guard & { timers: MatchRow["timers"] }) {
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
          .where(scopedGuard(p));
        if (!updatedOne(changed)) return false;
        await tx.insert(matchCommands).values({
          matchId: p.matchId,
          seat: p.input.actorSeat,
          commandId: p.input.commandId,
          normalizedIntent: p.normalizedIntent,
          fromVersion: p.expectedCommitVersion,
          toVersion: p.expectedCommitVersion + 1,
          inputPayload: p.input,
          receipt: { kind: "host-terminal.v1", timers: p.timers },
        });
        await tx
          .insert(matchResults)
          .values(storedResult(p.matchId, p.terminalResult))
          .onConflictDoNothing();
        return true;
      });
    },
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
    async resumeVerified(p: Guard) {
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
    async getMatchReplay(id: string) {
      return db.transaction(async (tx) => {
        // All writers update this row before appending evidence. Hold it through
        // the last read to avoid comparing two different commit versions.
        const [match] = await tx.select().from(matches).where(byId(id)).for("share");
        if (!match)
          return {
            match: undefined,
            result: undefined,
            commands: [],
            ruleEvents: [],
            presentationEvents: [],
          };
        const [result] = await tx.select().from(matchResults).where(eq(matchResults.matchId, id));
        const presentationEvents = await tx
          .select()
          .from(matchPresentationEvents)
          .where(
            and(
              eq(matchPresentationEvents.matchId, id),
              eq(matchPresentationEvents.audience, "public"),
            ),
          )
          .orderBy(asc(matchPresentationEvents.id));
        const commands = await tx
          .select()
          .from(matchCommands)
          .where(eq(matchCommands.matchId, id))
          .orderBy(asc(matchCommands.id));
        const ruleEvents = await tx
          .select()
          .from(matchRuleEvents)
          .where(eq(matchRuleEvents.matchId, id))
          .orderBy(asc(matchRuleEvents.id));
        return {
          match,
          result: result && {
            winner: result.winner,
            reason: result.reason,
            ...result.presentation,
          },
          presentationEvents,
          commands,
          ruleEvents,
        };
      });
    },
  };
}
