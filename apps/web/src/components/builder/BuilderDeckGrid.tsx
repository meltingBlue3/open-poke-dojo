import { BuilderCardControls } from "./BuilderCardControls";
import { CardFace } from "@open-poke-dojo/ui";
import { checkCanAddCard } from "../../utils/deckBuilderUtils";
import { BuilderUnavailableBox } from "./BuilderUnavailableBox";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderDeckGrid({ model }: { model: BuilderModel }) {
  const { isMobile, setZoomCard, deck, scopedCards, grouped, violations, adjustCard } = model;

  return (
    <div className="builder-deck-sections">
      <BuilderUnavailableBox model={model} />
      {grouped.sections.map((section) => {
        if (section.entries.length === 0) return null;
        return (
          <div
            key={section.id}
            className="builder-deck-section"
            data-testid={`builder-section-${section.id}`}
          >
            <div className="builder-section-hd">
              <span>
                <i className={`builder-sec-dot is-${section.id}`} aria-hidden="true" />
                {section.label}
              </span>
              <small>{section.total} 张</small>
            </div>
            <div className={isMobile ? "builder-deck-grid is-mobile" : "builder-deck-grid"}>
              {section.entries.map(({ printId, count, card }) => {
                const addCheck = checkCanAddCard(deck.cards, card, scopedCards, 1);
                const cardIssues = violations.get(printId);
                return (
                  <div
                    key={printId}
                    className={`builder-deck-card${cardIssues?.length ? " has-violation" : ""}`}
                    data-testid={`deck-card-slot-${printId}`}
                    onContextMenu={(e) => {
                      if (!isMobile) {
                        e.preventDefault();
                        void adjustCard(printId, -1);
                      }
                    }}
                  >
                    <div className="builder-deck-card-face">
                      <CardFace
                        card={card}
                        width="100%"
                        density="micro"
                        onClick={() => setZoomCard(card)}
                      />
                      {cardIssues && cardIssues.length > 0 && (
                        <span
                          className="builder-violation-badge"
                          data-testid={`deck-violation-${printId}`}
                          title={cardIssues.join(" · ")}
                        >
                          {cardIssues[0]}
                        </span>
                      )}
                      <BuilderCardControls
                        source="deck"
                        printId={printId}
                        name={card.name}
                        count={count}
                        addCheck={addCheck}
                        adjustCard={adjustCard}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
