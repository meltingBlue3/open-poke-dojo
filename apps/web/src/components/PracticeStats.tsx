import type { MatchHistoryRecord, UserDeck } from "../services/dojoStore";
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
  return (
    <>
      <div className="stat3" style={decks.length === 0 ? { marginBottom: 0 } : undefined}>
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
      {decks.length > 0 && (
        <div className="dojo-bars" data-testid="practice-deck-bars">
          {decks.slice(0, 3).map((d) => {
            let deckGames = 0;
            let deckWins = 0;
            for (const h of history) {
              if (h.mode === "solo_mirror") {
                const winner =
                  h.winnerSeat ?? (h.result === "draw" ? "draw" : h.result === "win" ? "A" : "B");
                if (h.myDeckName === d.name) {
                  deckGames += 1;
                  if (winner === "A") deckWins += 1;
                }
                if (h.opponentDeckName === d.name) {
                  deckGames += 1;
                  if (winner === "B") deckWins += 1;
                }
              } else if (h.myDeckName === d.name) {
                deckGames += 1;
                if (h.result === "win") deckWins += 1;
              }
            }
            const rate = deckGames ? Math.round((deckWins * 100) / deckGames) : 0;
            return (
              <div key={d.id} className="dbar-row">
                <span className="dn">{d.name}</span>
                <div className="dbar-track">
                  <i style={{ width: rate + "%", background: d.accentHex }} />
                </div>
                <span className="dv">{deckGames ? rate + "%" : "—"}</span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
