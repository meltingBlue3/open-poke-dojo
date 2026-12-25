import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderDeckList({ model }: { model: BuilderModel }) {
  const { deck, scopedCards, adjustCard } = model;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {deck.cards.map(({ printId, count }) => {
        const card = scopedCards[printId];
        if (!card)
          return (
            <div key={printId} data-testid={`deck-unavailable-${printId}`}>
              <span>
                当前赛制不可用 · #{printId} ×{count}
              </span>
              <span> · 请移除不可用牌</span>
            </div>
          );
        return (
          <div
            key={printId}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "7px 10px",
              borderRadius: 10,
              backgroundColor: "var(--surface2)",
              fontSize: 13,
            }}
          >
            <span style={{ fontWeight: 700 }}>{card.name}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                onClick={() => adjustCard(printId, -1)}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 6,
                  width: 24,
                  height: 24,
                  backgroundColor: "#fff",
                }}
              >
                -
              </button>
              <span style={{ minWidth: 20, textAlign: "center", fontWeight: 800 }}>{count}</span>
              <button
                type="button"
                onClick={() => adjustCard(printId, 1)}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 6,
                  width: 24,
                  height: 24,
                  backgroundColor: "#fff",
                }}
              >
                +
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
