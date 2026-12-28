import { CardBackSvg, CardFace, UiIcon } from "@open-poke-dojo/ui";
import type { BuilderModel } from "./useDeckBuilderState";

export function TestHandPrizes({
  model,
}: {
  model: BuilderModel & { testSession: NonNullable<BuilderModel["testSession"]> };
}) {
  const {
    isMobile,
    account,
    setZoomCard,
    scopedCards,
    testSession,
    revealPrizes,
    setRevealPrizes,
  } = model;
  return (
    <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 10,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 800 }}>6 张奖赏卡位</span>
        <button
          type="button"
          className={revealPrizes ? "btn btn-navy btn-sm" : "btn btn-ghost btn-sm"}
          data-testid="test-hand-prize-toggle-btn"
          onClick={() => setRevealPrizes((v) => !v)}
        >
          <UiIcon name={revealPrizes ? "eye-off" : "eye"} size={14} />
          {revealPrizes ? "隐藏奖赏卡" : "透视 6 张奖赏卡"}
        </button>
      </div>
      <div
        data-testid="test-hand-prizes"
        data-prizes-revealed={revealPrizes ? "true" : "false"}
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(6, minmax(0, 1fr))",
          gap: 8,
        }}
      >
        {testSession.prizes.map((pid, idx) => {
          const card = scopedCards[pid];
          if (!revealPrizes || !card) {
            return (
              <CardBackSvg key={`pr-${idx}`} backId={account.cosmetics.cardBackId} width="100%" />
            );
          }
          return (
            <CardFace
              key={`pr-${pid}-${idx}`}
              card={card}
              width="100%"
              density="compact"
              onClick={() => setZoomCard(card)}
            />
          );
        })}
      </div>
    </div>
  );
}
