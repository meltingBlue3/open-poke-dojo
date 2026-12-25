import { CardBackSvg, CardFace, UiIcon } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import type { DeckDetailModel } from "./useLobbyState";

export function DeckDetailPreview({ model }: { model: DeckDetailModel }) {
  const {
    isMobile,
    account,
    setZoomCard,
    format,
    inspectedDeck,
    inspectedLegality,
    inspectedBreakdown,
  } = model;
  return (
    <div className="deck-preview">
      {inspectedDeck.format === format && inspectedBreakdown.coverCards.length > 0 ? (
        <CardFace
          card={inspectedBreakdown.coverCards[0]!}
          width={isMobile ? 58 : 74}
          onClick={() => setZoomCard(inspectedBreakdown.coverCards[0]!)}
        />
      ) : (
        <CardBackSvg backId={account.cosmetics.cardBackId} width={isMobile ? 58 : 74} />
      )}
      <div>
        <b>{inspectedDeck.name}</b>
        <div
          data-testid="deck-validation-banner"
          style={{
            padding: "4px 8px",
            borderRadius: 12,
            backgroundColor: inspectedLegality.legal ? "#e6f8f1" : "#fff1f2",
            border: `1px solid ${inspectedLegality.legal ? "#a7f3d0" : "#fecdd3"}`,
            color: inspectedLegality.legal ? "var(--mint-d)" : "var(--coral-d)",
            fontSize: 12.5,
            fontWeight: 700,
          }}
        >
          {inspectedLegality.legal ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <UiIcon name="check" size={15} />
              已通过 {formatLabel(format)} 60 张合法性校验
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <UiIcon name="lock" size={15} />
                {inspectedBreakdown.total < 60
                  ? `未满 60 张草稿（${inspectedBreakdown.total}/60）`
                  : "当前赛制锁定出战"}
              </div>
              {inspectedLegality.reasons.map((r) => (
                <div key={r} style={{ fontSize: 11.5, fontWeight: 600 }}>
                  • {r}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
