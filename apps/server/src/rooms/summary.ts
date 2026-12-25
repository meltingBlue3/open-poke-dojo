import { DEFAULT_RULES_BEHAVIORS } from "@open-poke-dojo/rules";
import { visibleFaces } from "./faces.js";
import { lookup, readMatch, type MatchState, type SeatId } from "@open-poke-dojo/engine";
import {
  MatchResultSummarySchema,
  type MatchResultSummary,
  type ReplayTurnSummary,
  type PublicCardFaces,
} from "@open-poke-dojo/protocol";
import type { MatchSummary, matchPresentationEvents } from "@open-poke-dojo/database";
export type PublicEvent = typeof matchPresentationEvents.$inferInsert;
export function publicEvents(s: MatchState, turn: number, offset = 0): PublicEvent[] {
  const v = readMatch(s, { role: "public_replay" }, DEFAULT_RULES_BEHAVIORS);
  if (!("events" in v)) throw Error("Projection failed");
  return v.events.slice(offset).map((event, idx) => ({
    matchId: s.config.matchId,
    commitVersion: s.commitVersion,
    turn: v.eventTurns[offset + idx] ?? turn,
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
export function result(
  s: MatchState,
  events: PublicEvent[],
  winner: MatchResultSummary["winner"],
  reason: string,
  frozenFaces: PublicCardFaces,
) {
  const prizes = (seat: SeatId) => s.players[seat].prizes.filter((p) => !p.card).length;
  const stats = {
    totalDamage: 0,
    knockouts: s.events.filter((e) => e.type === "knockout").length,
    supportersPlayed: 0,
    evolutions: s.inputs.filter(
      (i) => i.payload.type === "action" && i.payload.action.kind === "evolve",
    ).length,
  };
  const keys = new Set<number>();
  for (const { event: e } of events) {
    if (e.type === "damage") stats.totalDamage += e.D6;
    if (e.type === "trainerUsed")
      for (const id of e.prints) {
        keys.add(id);
        const card = lookup(s.config.content, id);
        if (card.category === "trainer" && card.subtype === "supporter") stats.supportersPlayed++;
      }
  }
  const summary = MatchResultSummarySchema.parse({
    matchId: s.config.matchId,
    winner,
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
