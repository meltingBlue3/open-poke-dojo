import { visibleFaces } from "./faces.js";
import {
  lookup,
  type MatchHotState,
  type MatchContentBundle,
  type TransitionDelta,
  type SeatId,
} from "@open-poke-dojo/engine";
import {
  MatchResultSummarySchema,
  type MatchResultSummary,
  type ReplayTurnSummary,
  type PublicCardFaces,
} from "@open-poke-dojo/protocol";
import type { MatchSummary, matchPresentationEvents } from "@open-poke-dojo/database";
export type PublicEvent = typeof matchPresentationEvents.$inferInsert;
export function publicEvents({ state, views }: TransitionDelta): PublicEvent[] {
  const v = views.public_replay;
  return v.events.map((event, idx) => ({
    matchId: state.matchId,
    commitVersion: state.commitVersion,
    turn: v.eventTurns[idx]!,
    audience: "public",
    event,
  }));
}
export function timeline(events: PublicEvent[]) {
  const turns: ReplayTurnSummary[] = [];
  for (const { turn, event } of events) {
    if (turns.at(-1)?.turn !== turn) turns.push({ turn, seat: event.seat, events: [] });
    turns.at(-1)!.events.push(event);
  }
  return turns;
}
export function terminalReason(
  s: MatchHotState,
  winner: MatchResultSummary["winner"],
  reason: string,
): NonNullable<MatchResultSummary["reason"]> {
  if (reason === "timeout" || reason === "concede" || reason === "deck_out") return reason;
  if (winner === "draw") return "simultaneous";
  const wonPrizes = s.players[winner].prizes.every((p) => !p.card);
  const rival = s.players[winner === "A" ? "B" : "A"];
  const empty = !rival.active && !rival.bench.length;
  if (empty && wonPrizes) return "both_conditions";
  if (empty) return "empty_board";
  return wonPrizes ? "prizes" : "ordinary";
}
export function result(
  s: MatchHotState,
  content: MatchContentBundle,
  events: PublicEvent[],
  winner: MatchResultSummary["winner"],
  reason: string,
  frozenFaces: PublicCardFaces,
) {
  const prizes = (seat: SeatId) => s.players[seat].prizes.filter((p) => !p.card).length;
  const stats = { ...s.stats, totalDamage: 0, supportersPlayed: 0 };
  const keys = new Set<string>();
  for (const { event: e } of events) {
    if (e.type === "damage") stats.totalDamage += e.D6;
    if (e.type === "trainerUsed")
      for (const id of e.prints) {
        keys.add(id);
        const card = lookup(content, id);
        if (card.category === "trainer" && card.subtype === "supporter") stats.supportersPlayed++;
      }
  }
  const summary = MatchResultSummarySchema.parse({
    matchId: s.matchId,
    winner,
    reason: terminalReason(s, winner, reason),
    prizeScore: { A: prizes("A"), B: prizes("B") },
    stats,
    keyCardPrintIds: [...keys].slice(0, 3),
    timeline: timeline(events),
  });
  return { winner, reason, summary, faces: visibleFaces(frozenFaces, summary) };
}
import { fail } from "../sessions/failure.js";
export function seatFor(r: MatchSummary, user: string, mirrorSeat?: SeatId) {
  if (mirrorSeat) {
    if (r.mode !== "solo_mirror" || user !== r.seatAUserId || user !== r.seatBUserId) fail(403);
    return mirrorSeat;
  }
  return r.seatAUserId === user ? "A" : r.seatBUserId === user ? "B" : null;
}
export function meta(r: MatchSummary, user: string) {
  const {
    id: matchId,
    mode,
    format,
    roomCode,
    status,
    allowSpectators,
    seatATrainerId,
    seatBTrainerId,
    seatADeckName,
    seatBDeckName,
    seatAName,
    seatBName,
    createdAt,
    endedAt,
  } = r;
  return {
    matchId,
    mode,
    format,
    roomCode,
    status,
    allowSpectators,
    seat: seatFor(r, user),
    contentVersion: r.contentVersion,
    seatATrainerId,
    seatBTrainerId,
    seatADeckName,
    seatBDeckName,
    seatAName,
    seatBName,
    createdAt,
    endedAt,
  };
}
