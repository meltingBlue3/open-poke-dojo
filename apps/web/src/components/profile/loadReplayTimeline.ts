import {
  formatReplayTimelineHighlights,
  type useDojoStore,
  type MatchHistoryRecord,
} from "../../services/dojoStore";

export const loadReplayTimeline =
  (
    fetchMatchReplay: ReturnType<typeof useDojoStore.getState>["fetchMatchReplay"],
    setTimelineRecord: React.Dispatch<React.SetStateAction<MatchHistoryRecord | null>>,
    setReplayLoading: (value: boolean) => void,
  ) =>
  async (item: MatchHistoryRecord) => {
    setTimelineRecord(item);
    setReplayLoading(true);
    try {
      const replay = await fetchMatchReplay(item.id);
      if (replay) {
        const highlights = formatReplayTimelineHighlights(
          replay.timeline,
          replay.matchMeta.seatAName,
          replay.matchMeta.seatBName,
          replay.faces,
          {
            mode: replay.matchMeta.mode,
            deckAName: replay.matchMeta.seatADeckName ?? item.myDeckName,
            deckBName: replay.matchMeta.seatBDeckName ?? item.opponentDeckName,
          },
        );
        const mySeat =
          replay.matchMeta.mode === "solo_mirror" ? "A" : (replay.matchMeta.seat ?? "A");
        const alignedPrizeScore =
          mySeat === "B"
            ? { A: replay.result.prizeScore.B, B: replay.result.prizeScore.A }
            : replay.result.prizeScore;
        setTimelineRecord((cur) =>
          cur && cur.id === item.id
            ? {
                ...cur,
                faces: replay.faces,
                prizeScore: alignedPrizeScore,
                stats: replay.result.stats,
                keyCardPrintIds:
                  replay.result.keyCardPrintIds.length > 0
                    ? replay.result.keyCardPrintIds
                    : cur.keyCardPrintIds,
                turnHighlights: highlights,
              }
            : cur,
        );
      }
    } finally {
      setReplayLoading(false);
    }
  };
