import type { MatchHistoryRecord, UserDeck } from "../services/dojoStore";

interface DeckPracticeSummary {
  deck: UserDeck;
  games: number;
  wins: number;
  rate: number;
}

function summarizeDeckPerformance(
  decks: UserDeck[],
  history: MatchHistoryRecord[],
): DeckPracticeSummary[] {
  const rows = decks.map((deck) => {
    let games = 0;
    let wins = 0;
    for (const h of history) {
      if (h.mode === "solo_mirror") {
        const winner =
          h.winnerSeat ?? (h.result === "draw" ? "draw" : h.result === "win" ? "A" : "B");
        if (h.myDeckName === deck.name) {
          games += 1;
          if (winner === "A") wins += 1;
        }
        if (h.opponentDeckName === deck.name) {
          games += 1;
          if (winner === "B") wins += 1;
        }
      } else if (h.myDeckName === deck.name) {
        games += 1;
        if (h.result === "win") wins += 1;
      }
    }
    return {
      deck,
      games,
      wins,
      rate: games ? Math.round((wins * 100) / games) : 0,
    };
  });

  const played = rows.filter((row) => row.games > 0).sort((a, b) => b.games - a.games);
  return (played.length > 0 ? played : rows).slice(0, 3);
}

export function PracticeStats({
  history,
  decks,
}: {
  history: MatchHistoryRecord[];
  decks: UserDeck[];
}) {
  const totalMatches = history.length;
  const nonMirror = history.filter((h) => h.mode !== "solo_mirror");
  const wins = nonMirror.filter((h) => h.result === "win").length;
  const practiceWinRate = nonMirror.length
    ? `${Math.round((100 * wins) / nonMirror.length)}%`
    : "—";
  const deckSummaries = totalMatches > 0 ? summarizeDeckPerformance(decks, history) : [];

  return (
    <>
      <div className={deckSummaries.length === 0 ? "stat3 is-flush" : "stat3"}>
        <div>
          <b>{totalMatches}</b>
          <span>近期对局</span>
        </div>
        <div>
          <b data-testid="practice-win-rate">{practiceWinRate}</b>
          <span>测试胜率</span>
        </div>
        <div>
          <b>{history.filter((h) => h.mode === "solo_mirror").length}</b>
          <span>双边试牌</span>
        </div>
      </div>

      {deckSummaries.length > 0 && (
        <div className="stats-deck-bars" data-testid="practice-deck-bars">
          {deckSummaries.map(({ deck, games, rate }) => (
            <div key={deck.id} className="stats-deck-row">
              <div className="stats-deck-meta">
                <span className="stats-deck-name" title={deck.name}>
                  {deck.name}
                </span>
                <span className="stats-deck-val">{games > 0 ? `${games} 场 · ${rate}%` : "—"}</span>
              </div>
              <div className="dbar-track">
                <i
                  style={{
                    width: `${games > 0 ? Math.max(rate, 4) : 0}%`,
                    background: deck.accentHex,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
