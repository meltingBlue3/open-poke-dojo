import { type SeatId } from "@open-poke-dojo/engine";
import { type MatchResultSummary, type PublicCardFaces } from "@open-poke-dojo/protocol";
import { closingLabel } from "../../hooks/battle/fx/lifecycle";
import { type ServerMatchMeta } from "../apiClient";
import { remoteClient } from "../remoteClient";
import {
  type BattleLogEntry,
  type ClientMatchResultSummary,
  type MatchSnapshot,
} from "../matchView";
import { type MatchHistoryRecord, type LastResultMeta, type StoreContext } from "./types";
import {
  formatMatchSeatLabel,
  formatReplayTimelineHighlights,
  collectObservedKeyPrints,
} from "./matchMappers";

function resultDeckNames(
  current: MatchSnapshot | null,
  cachedMeta: ServerMatchMeta | undefined,
  seatAName: string,
  seatBName: string,
) {
  const deckAName = cachedMeta?.seatADeckName ?? current?.deckAName ?? seatAName;
  const deckBName = cachedMeta?.seatBDeckName ?? current?.deckBName ?? seatBName;
  return { deckAName, deckBName };
}
function resultNames(
  summary: MatchResultSummary,
  current: MatchSnapshot | null,
  cachedMeta: ServerMatchMeta | undefined,
): LastResultMeta {
  const mode = cachedMeta?.mode ?? current?.mode ?? "online_matchmaking";
  const seatAName = cachedMeta?.seatAName ?? current?.seatAName ?? "训练家 A";
  const seatBName = cachedMeta?.seatBName ?? current?.seatBName ?? "训练家 B";
  const { deckAName, deckBName } = resultDeckNames(current, cachedMeta, seatAName, seatBName);
  return { matchId: summary.matchId, mode, seatAName, seatBName, deckAName, deckBName };
}

function resultDetails(
  summary: MatchResultSummary,
  faces: PublicCardFaces,
  current: MatchSnapshot | null,
  cachedMeta: ServerMatchMeta | undefined,
) {
  const resultMeta = resultNames(summary, current, cachedMeta);
  const { mode, seatAName, seatBName, deckAName, deckBName } = resultMeta;
  const labelOpts = { mode, deckAName, deckBName };
  const labelA = formatMatchSeatLabel("A", seatAName, seatBName, labelOpts);
  const labelB = formatMatchSeatLabel("B", seatAName, seatBName, labelOpts);
  const keyCardPrintIds =
    summary.keyCardPrintIds.length > 0
      ? summary.keyCardPrintIds
      : collectObservedKeyPrints(current?.envelope ?? null, faces);

  const clientSummary: ClientMatchResultSummary = {
    ...summary,
    keyCardPrintIds,
  };

  const logs: BattleLogEntry[] = [
    {
      id: "log-start",
      turn: 0,
      seat: "system",
      text:
        mode === "solo_mirror"
          ? `双边试牌：${labelA} vs ${labelB}`
          : `在线对局：${seatAName} vs ${seatBName}`,
    },
    ...formatReplayTimelineHighlights(summary.timeline, seatAName, seatBName, faces, labelOpts).map(
      (h, idx) => ({
        id: `res-ev-${idx + 1}`,
        turn: h.turn,
        seat: (h.actor === labelA ? "A" : "B") as SeatId,
        text: h.summary,
      }),
    ),
  ];

  return { clientSummary, resultMeta, logs };
}
function historyRecord(
  summary: MatchResultSummary,
  faces: PublicCardFaces,
  current: MatchSnapshot | null,
  cachedMeta: ServerMatchMeta | undefined,
  resultMeta: LastResultMeta,
  keyCardPrintIds: string[],
) {
  const { mode, seatAName, seatBName, deckAName, deckBName } = resultMeta;
  const labelOpts = { mode, deckAName, deckBName };
  const isSoloMirror = mode === "solo_mirror";
  const mySeat: SeatId = isSoloMirror
    ? "A"
    : current?.envelope.observerRole.role === "player"
      ? current.envelope.observerRole.seat
      : (cachedMeta?.seat ?? "A");
  const oppName = mySeat === "A" ? seatBName : seatAName;
  const myDeckName = mySeat === "A" ? deckAName : deckBName;
  const oppDeckName = mySeat === "A" ? deckBName : deckAName;

  const alignedPrizeScore =
    mySeat === "A" ? summary.prizeScore : { A: summary.prizeScore.B, B: summary.prizeScore.A };

  const matchFormat = cachedMeta?.format ?? current?.format;
  // A result may arrive before the first view. In that case let authenticated
  // history supply the format rather than guessing from the current catalog.
  const record: MatchHistoryRecord | null = matchFormat
    ? {
        id: summary.matchId,
        dateLabel: "刚刚",
        mode,
        format: matchFormat,
        myDeckName,
        opponentName: oppName,
        opponentDeckName: oppDeckName,
        result: summary.winner === "draw" ? "draw" : summary.winner === mySeat ? "win" : "loss",
        winnerSeat: summary.winner,
        prizeScore: alignedPrizeScore,
        stats: summary.stats,
        keyCardPrintIds,
        faces,
        turnHighlights: formatReplayTimelineHighlights(
          summary.timeline,
          seatAName,
          seatBName,
          faces,
          labelOpts,
        ),
      }
    : null;

  return { mySeat, record };
}
export function applyRemoteBattleResult(
  ctx: StoreContext,
  summary: MatchResultSummary,
  faces: PublicCardFaces,
): void {
  const { set, get, runtime } = ctx;
  const state = get();
  const current = state.activeMatch?.matchId === summary.matchId ? state.activeMatch : null;
  const matchesActivePlayer =
    state.onlineMatchId === summary.matchId ||
    (!current?.isSpectator && current?.matchId === summary.matchId);
  const matchesSpectator =
    state.spectatingMatchId === summary.matchId ||
    (Boolean(current?.isSpectator) && current?.matchId === summary.matchId);

  if (!matchesActivePlayer && !matchesSpectator) {
    return;
  }

  runtime.expectedMatchIds.delete(summary.matchId);

  const cachedMeta = runtime.matchMetaCache.get(summary.matchId);
  const { clientSummary, resultMeta, logs } = resultDetails(summary, faces, current, cachedMeta);
  if (matchesSpectator) {
    runtime.leaveSpectateChannelIfActive();
    remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
    // The finished public board carries the closing caption after the channel
    // closes. A second notice would cover the room and player information.
    const candidate = current?.isSpectator && current.ended ? current : null;
    const finalBoard = candidate && closingLabel(candidate.envelope.view) ? candidate : null;
    set({
      lastResult: clientSummary,
      lastResultFaces: faces,
      lastResultRole: "spectator",
      lastResultMeta: resultMeta,
      lastMatchLogs: logs,
      spectatingMatchId: null,
      spectatingRoomCode: null,
      activeMatch: finalBoard,
      pausedReason: null,
      route: "result",
      toastMessage: finalBoard ? null : "观战的对局已结束",
    });
    return;
  }

  const { mySeat, record } = historyRecord(
    summary,
    faces,
    current,
    cachedMeta,
    resultMeta,
    clientSummary.keyCardPrintIds,
  );
  remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });

  set((prev) => ({
    lastResult: clientSummary,
    lastResultFaces: faces,
    lastResultRole: mySeat,
    lastResultMeta: resultMeta,
    lastMatchLogs: logs.length > 1 ? logs : (current?.logs ?? logs),
    onlineMatchId: null,
    activeRoom: null,
    pausedReason: null,
    matchError: null,
    activeMatch: current ? { ...current, ended: true } : null,
    history: record
      ? [record, ...prev.history.filter((h) => h.id !== record.id)].slice(0, 30)
      : prev.history,
    route: "result",
  }));

  void get().refreshMatchHistory();
}
