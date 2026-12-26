import { and, eq, or, ne } from "drizzle-orm";
import type { DojoDatabase } from "./client.js";
import {
  matches,
  matchCommands,
  matchRuleEvents,
  matchPresentationEvents,
  type matchResults,
} from "./schema.js";
export type MatchRow = typeof matches.$inferSelect;
export type MatchTransaction = Parameters<Parameters<DojoDatabase["db"]["transaction"]>[0]>[0];
export type MatchGuard = { matchId: string; expectedCommitVersion: number; writerLease: string };
export type MatchTerminalResult = Pick<typeof matchResults.$inferInsert, "winner" | "reason"> &
  (typeof matchResults.$inferInsert)["presentation"];
export function storedResult(
  matchId: string,
  { winner, reason, summary, faces }: MatchTerminalResult,
) {
  return { matchId, winner, reason, presentation: { summary, faces } };
}
export type MatchEvents = {
  ruleEvents: (typeof matchRuleEvents.$inferInsert)["event"][];
  presentationEvents: (typeof matchPresentationEvents.$inferInsert)[];
};
export type MatchTransition = MatchGuard &
  MatchEvents &
  Pick<
    typeof matchCommands.$inferInsert,
    "seat" | "commandId" | "normalizedIntent" | "inputPayload" | "receipt"
  > &
  Pick<MatchRow, "stateSnapshot" | "timers"> & {
    terminalResult?: MatchTerminalResult;
    beforeCommitHook?: () => unknown;
  };
// pg and PGlite report affected rows under different names. No RETURNING * on a tick.
export function updatedOne(result: { rowCount: number | null } | { affectedRows?: number }) {
  return ("rowCount" in result ? result.rowCount : result.affectedRows) === 1;
}
const guard = (p: MatchGuard) =>
  and(
    eq(matches.id, p.matchId),
    eq(matches.writerLease, p.writerLease),
    eq(matches.commitVersion, p.expectedCommitVersion),
    eq(matches.status, "active"),
  );
export const participant = (id: string) =>
  or(eq(matches.seatAUserId, id), eq(matches.seatBUserId, id));
export const key = (id: string, seat: MatchTransition["seat"], command: string) =>
  and(
    eq(matchCommands.matchId, id),
    eq(matchCommands.seat, seat),
    eq(matchCommands.commandId, command),
  );
export async function appendMatchEvents(
  tx: MatchTransaction,
  matchId: string,
  commitVersion: number,
  e: MatchEvents,
) {
  if (e.ruleEvents.length)
    await tx
      .insert(matchRuleEvents)
      .values(
        e.ruleEvents.map((event, eventIndex) => ({ matchId, commitVersion, eventIndex, event })),
      );
  if (e.presentationEvents.length)
    await tx.insert(matchPresentationEvents).values(e.presentationEvents);
}
export function matchFilters(verification: boolean) {
  const scope = (verification ? eq : ne)(matches.contentVersion, "verification");
  const byId = (id: string) => and(scope, eq(matches.id, id));
  const scopedGuard = (p: MatchGuard) => and(scope, guard(p));
  return { scope, byId, scopedGuard };
}
