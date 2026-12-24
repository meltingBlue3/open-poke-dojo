import { type SeatId } from "@open-poke-dojo/engine";
import {
  type BattleViewEnvelope,
  type MatchMode,
  type PublicCardFaces,
  type ReplayTurnSummary,
} from "@open-poke-dojo/protocol";
import { type ServerHistoryItem, type ServerMatchMeta } from "../apiClient";
import {
  formatProjectedEvent,
  formatProjectedEventSegments,
  type BattleLogEntry,
  type MatchSnapshot,
} from "../matchView";
import { type MatchHistoryRecord } from "./types";

export function formatDateLabel(iso: string | null): string {
  if (!iso) return "刚刚";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "刚刚";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function formatMatchSeatLabel(
  seat: SeatId,
  seatAName: string,
  seatBName: string,
  options?: { mode?: MatchMode; deckAName?: string | undefined; deckBName?: string | undefined },
): string {
  const mode = options?.mode;
  const deckA = options?.deckAName;
  const deckB = options?.deckBName;
  if (mode === "solo_mirror" || seatAName === seatBName) {
    const deck = seat === "A" ? deckA : deckB;
    return deck ? `${seat}·${deck}` : `席位 ${seat}`;
  }
  return seat === "A" ? seatAName : seatBName;
}

export function formatReplayTimelineHighlights(
  timeline: ReplayTurnSummary[],
  seatAName: string,
  seatBName: string,
  faces: PublicCardFaces,
  options?: { mode?: MatchMode; deckAName?: string | undefined; deckBName?: string | undefined },
): { turn: number; actor: string; summary: string }[] {
  const seatLabel = (s: SeatId) => formatMatchSeatLabel(s, seatAName, seatBName, options);
  const out: { turn: number; actor: string; summary: string }[] = [];
  for (const turnItem of timeline) {
    for (const ev of turnItem.events) {
      out.push({
        turn: Math.max(1, turnItem.turn),
        actor: seatLabel(ev.seat),
        summary: formatProjectedEvent(ev, seatLabel, faces),
      });
    }
  }
  return out;
}

export function mapServerHistoryItem(item: ServerHistoryItem): MatchHistoryRecord {
  const isSoloMirror = item.mode === "solo_mirror";
  const mySeat: SeatId = isSoloMirror ? "A" : (item.seat ?? "A");
  const oppSeat: SeatId = mySeat === "A" ? "B" : "A";
  const myName = mySeat === "A" ? item.seatAName : item.seatBName;
  const oppName = oppSeat === "A" ? item.seatAName : item.seatBName;
  const myDeckName = (mySeat === "A" ? item.seatADeckName : item.seatBDeckName) ?? myName;
  const oppDeckName = (oppSeat === "A" ? item.seatADeckName : item.seatBDeckName) ?? oppName;
  const res: "win" | "loss" | "draw" =
    item.result.winner === "draw" ? "draw" : item.result.winner === mySeat ? "win" : "loss";
  const alignedPrizeScore =
    mySeat === "A"
      ? item.result.prizeScore
      : { A: item.result.prizeScore.B, B: item.result.prizeScore.A };

  return {
    id: item.matchId,
    dateLabel: formatDateLabel(item.endedAt ?? item.createdAt),
    mode: item.mode,
    format: item.format,
    myDeckName,
    opponentName: oppName,
    opponentDeckName: oppDeckName,
    result: res,
    winnerSeat: item.result.winner,
    prizeScore: alignedPrizeScore,
    stats: item.result.stats,
    faces: item.faces,
    keyCardPrintIds: item.result.keyCardPrintIds,
    turnHighlights: formatReplayTimelineHighlights(
      item.result.timeline,
      item.seatAName,
      item.seatBName,
      item.faces,
      { mode: item.mode, deckAName: item.seatADeckName, deckBName: item.seatBDeckName },
    ),
  };
}

export function collectObservedKeyPrints(
  envelope: BattleViewEnvelope | null,
  faces: PublicCardFaces,
): number[] {
  if (!envelope) return [];
  const prints: number[] = [];
  for (const s of ["A", "B"] as const) {
    const pl = envelope.view.players[s];
    if (pl.active && !("faceDown" in pl.active)) prints.push(pl.active.print);
    for (const b of pl.bench) {
      if (!("faceDown" in b)) prints.push(b.print);
    }
    prints.push(...pl.discard);
  }
  const unique: number[] = [];
  for (const pid of prints) {
    if (faces[pid] && !unique.includes(pid)) {
      unique.push(pid);
    }
    if (unique.length === 3) break;
  }
  return unique;
}

export function buildRemoteLogs(
  envelope: BattleViewEnvelope,
  seatAName: string,
  seatBName: string,
  deckAName: string,
  deckBName: string,
  faces: PublicCardFaces,
): BattleLogEntry[] {
  const labelOpts = { mode: envelope.mode, deckAName, deckBName };
  const seatLabel = (s: SeatId) => formatMatchSeatLabel(s, seatAName, seatBName, labelOpts);
  const startText =
    envelope.mode === "solo_mirror"
      ? `双边试牌：${seatLabel("A")} vs ${seatLabel("B")}`
      : `在线对局：${seatAName} vs ${seatBName}`;
  const logs: BattleLogEntry[] = [
    {
      id: "log-start",
      turn: 0,
      seat: "system",
      text: startText,
    },
  ];
  const eventTurns = envelope.view.eventTurns;
  envelope.recentEvents.forEach((ev, idx) => {
    const turn = eventTurns?.[idx] ?? Math.max(0, envelope.view.turn);
    logs.push({
      id: `log-ev-${idx + 1}`,
      turn,
      seat: ev.seat,
      text: formatProjectedEvent(ev, seatLabel, faces),
      segments: formatProjectedEventSegments(ev, seatLabel, faces),
    });
  });
  return logs;
}

function snapshotNames(
  envelope: BattleViewEnvelope,
  meta: ServerMatchMeta | null,
  prev: MatchSnapshot | null,
  roomCodeFallback: string | null,
) {
  const sameMatch = prev && prev.matchId === envelope.matchId;
  const seatAName = meta?.seatAName ?? (sameMatch ? prev.seatAName : "训练家 A");
  const seatBName =
    meta?.seatBName ??
    (sameMatch ? prev.seatBName : envelope.mode === "ai_practice" ? "道馆 AI" : "训练家 B");
  const deckAName = meta?.seatADeckName ?? (sameMatch ? prev.deckAName : seatAName);
  const deckBName = meta?.seatBDeckName ?? (sameMatch ? prev.deckBName : seatBName);
  const roomCode = meta?.roomCode ?? (sameMatch ? (prev.roomCode ?? null) : roomCodeFallback);
  return { seatAName, seatBName, deckAName, deckBName, roomCode };
}

export function buildRemoteSnapshot(
  envelope: BattleViewEnvelope,
  meta: ServerMatchMeta | null,
  prev: MatchSnapshot | null,
  roomCodeFallback: string | null,
  faces: PublicCardFaces,
): MatchSnapshot {
  const isSpectator = envelope.observerRole.role !== "player";
  const activeSeat: SeatId =
    envelope.observerRole.role === "player" ? envelope.observerRole.seat : "A";
  const sameMatch = prev && prev.matchId === envelope.matchId;
  const { seatAName, seatBName, deckAName, deckBName, roomCode } = snapshotNames(
    envelope,
    meta,
    prev,
    roomCodeFallback,
  );

  return {
    matchId: envelope.matchId,
    mode: envelope.mode,
    format: envelope.format,
    deckAName,
    deckBName,
    seatAName,
    seatBName,
    aiDifficulty: sameMatch ? prev.aiDifficulty : "tactical",
    activeSeat,
    envelope,
    otherSeatPending:
      envelope.mode === "solo_mirror" &&
      !isSpectator &&
      !envelope.prompt &&
      !envelope.legalActions.length &&
      !envelope.view.result,
    faces,
    logs: buildRemoteLogs(envelope, seatAName, seatBName, deckAName, deckBName, faces),
    ended: Boolean(envelope.view.result || envelope.view.window === "ended"),
    isSpectator,
    roomCode,
  };
}
