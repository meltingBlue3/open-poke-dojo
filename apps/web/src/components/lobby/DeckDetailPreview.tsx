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
      <div style={{ minWidth: 0, flex: 1 }}>
        <b>{inspectedDeck.name}</b>
        <div
          data-testid="deck-validation-banner"
          className={`lobby-validation-banner ${inspectedLegality.legal ? "is-legal" : "is-illegal"}`}
        >
          {inspectedLegality.legal ? (
            <div className="lobby-validation-row">
              <UiIcon name="check" size={15} />
              已通过 {formatLabel(format)} 60 张合法性校验
            </div>
          ) : (
            <div className="lobby-validation-reasons">
              <div className="lobby-validation-row">
                <UiIcon name="lock" size={15} />
                {inspectedBreakdown.total < 60
                  ? `未满 60 张草稿（${inspectedBreakdown.total}/60）`
                  : "当前赛制锁定出战"}
              </div>
              {inspectedLegality.reasons.map((r) => (
                <div key={r} className="lobby-validation-reason">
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
