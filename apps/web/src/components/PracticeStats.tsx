import type { MatchHistoryRecord, UserDeck } from "../services/dojoStore";
export function PracticeStats({
  history,
  decks,
}: {
  history: MatchHistoryRecord[];
  decks: UserDeck[];
}) {
  const totalMatches = history.length;
  const wins = history.filter((h) => h.result === "win").length;
  const practiceWinRate = totalMatches ? `${Math.round((100 * wins) / totalMatches)}%` : "—";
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
            const played = history.filter((h) => h.myDeckName === d.name);
            const rate = played.length
              ? Math.round((played.filter((h) => h.result === "win").length * 100) / played.length)
              : 0;
            return (
              <div key={d.id} className="dbar-row">
                <span className="dn">{d.name}</span>
                <div className="dbar-track">
                  <i style={{ width: rate + "%", background: d.accentHex }} />
                </div>
                <span className="dv">{played.length ? rate + "%" : "—"}</span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
