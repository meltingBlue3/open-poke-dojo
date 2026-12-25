import { CardFace } from "@open-poke-dojo/ui";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderDeckGrid({ model }: { model: BuilderModel }) {
  const { setZoomCard, deck, scopedCards, adjustCard } = model;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(4,minmax(0,1fr))",
        gap: 8,
      }}
    >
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
          <div key={printId} style={{ position: "relative" }}>
            <CardFace card={card} width="100%" density="micro" onClick={() => setZoomCard(card)} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: 4,
                backgroundColor: "var(--surface2)",
                borderRadius: 8,
                padding: "2px 4px",
                fontSize: 11,
                fontWeight: 800,
              }}
            >
              <button
                type="button"
                data-testid={`deck-dec-${printId}`}
                onClick={() => adjustCard(printId, -1)}
                style={{
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  fontWeight: 900,
                }}
              >
                -
              </button>
              <span data-testid={`deck-count-${printId}`}>×{count}</span>
              <button
                type="button"
                data-testid={`deck-inc-${printId}`}
                onClick={() => adjustCard(printId, 1)}
                style={{
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  fontWeight: 900,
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
