import { and, eq, asc, sql } from "drizzle-orm";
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
import {
  type MatchEvents,
  type MatchGuard,
  type MatchRow,
  type MatchTerminalResult,
  type MatchTransition,
  appendMatchEvents,
  storedResult,
  updatedOne,
  key,
  type matchFilters,
} from "./matchRepository-shared.js";
type Context = { db: DojoDatabase["db"] } & ReturnType<typeof matchFilters>;
export async function createMatchRecord(
  { db, scope }: Context,
  {
    match,
    canStart,
    participants,
    ...events
  }: MatchEvents & {
    match: typeof matches.$inferInsert;
    canStart?: () => boolean;
    participants: { id: string; owner: string; revision: number; namespace: string }[];
  },
) {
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
}

export async function commitMatchTransition(
  { db, byId, scopedGuard }: Context,
  p: MatchTransition,
) {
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
    if (toVersion !== fromVersion + 1 || stateSnapshot.matchId !== matchId)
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
}

export async function commitTerminalOverride(
  { db, scopedGuard }: Context,
  p: MatchGuard & {
    input: TerminalInput;
    normalizedIntent: string;
    stateSnapshot: MatchRow["stateSnapshot"];
    concededBy: string | null;
    timers: MatchRow["timers"];
    terminalResult: MatchTerminalResult;
  },
) {
  return db.transaction(async (tx) => {
    if (
      p.stateSnapshot.matchId !== p.matchId ||
      p.stateSnapshot.commitVersion !== p.expectedCommitVersion + 1
    )
      throw Error("Invalid terminal transition");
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
}

export async function getMatchReplay({ db, byId }: Context, id: string) {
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
}
