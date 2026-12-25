import { drawNextTestCard } from "@open-poke-dojo/cards/client";
import { CardFace } from "@open-poke-dojo/ui";
import type { BuilderModel } from "./useDeckBuilderState";

export function TestHandCards({
  model,
}: {
  model: BuilderModel & { testSession: NonNullable<BuilderModel["testSession"]> };
}) {
  const {
    isMobile,
    setZoomCard,
    scopedCards,
    testSeed,
    testSession,
    setTestSession,
    openTestHand,
  } = model;
  return (
    <div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 800 }}>
          当前试抽手牌（<span data-testid="test-hand-count">{testSession.hand.length}</span> 张）
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            data-testid="test-hand-draw-one-btn"
            onClick={() => setTestSession((prev) => (prev ? drawNextTestCard(prev) : prev))}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "6px 12px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 12.5,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            + 抽 1 张
          </button>
          <button
            type="button"
            data-testid="test-hand-redealt-btn"
            onClick={() => openTestHand(testSeed + 31)}
            style={{
              border: "none",
              borderRadius: 9,
              padding: "6px 12px",
              backgroundColor: "var(--yellow)",
              color: "var(--navy)",
              fontSize: 12.5,
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            重新发牌
          </button>
        </div>
      </div>

      <div
        data-testid="test-hand-cards"
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(4, 1fr)" : "repeat(7, minmax(0, 1fr))",
          gap: 8,
        }}
      >
        {testSession.hand.map((pid, idx) => {
          const card = scopedCards[pid];
          if (!card) return null;
          const isBasicHit = testSession.basicIndices.includes(idx);
          return (
            <CardFace
              key={`${pid}-${idx}`}
              card={card}
              width="100%"
              density="compact"
              playable={isBasicHit}
              onClick={() => setZoomCard(card)}
            />
          );
        })}
      </div>
    </div>
  );
}
