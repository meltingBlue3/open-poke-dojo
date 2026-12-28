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
  const deckEmpty = testSession.remainingDeck.length === 0;

  return (
    <div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 8,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 800 }}>
          当前试抽手牌（<span data-testid="test-hand-count">{testSession.hand.length}</span> 张）
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-line btn-sm"
            data-testid="test-hand-draw-one-btn"
            disabled={deckEmpty}
            title={deckEmpty ? "牌库已抽空" : "从牌库顶再抽 1 张"}
            onClick={() => setTestSession((prev) => (prev ? drawNextTestCard(prev) : prev))}
          >
            {deckEmpty ? "牌库已空" : "+ 抽 1 张"}
          </button>
          <button
            type="button"
            className="btn btn-y btn-sm"
            data-testid="test-hand-redealt-btn"
            onClick={() => openTestHand(testSeed + 31)}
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
