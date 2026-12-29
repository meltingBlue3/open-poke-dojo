import { BuilderCardControls } from "./BuilderCardControls";
import { CatalogPrintTile } from "../CatalogPrintTile";
import { CatalogRecovery } from "../CatalogRecovery";
import { checkCatalogRowAddable } from "../../utils/deckBuilderUtils";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderCatalogResults({ model }: { model: BuilderModel }) {
  const { isMobile, format, deck, scopedCards, setSelection, countMap, browse, adjustCard } = model;
  return (
    <div className={isMobile ? "builder-catalog-grid is-mobile" : "builder-catalog-grid"}>
      {browse.error != null && (
        <div role="alert" className="builder-grid-status">
          <CatalogRecovery error={browse.error} retry={browse.retry} />
        </div>
      )}
      {!browse.page && !browse.error && (
        <span role="status" className="builder-grid-status">
          正在加载可玩卡牌…
        </span>
      )}
      {browse.page?.total === 0 && (
        <span className="builder-grid-status">没有匹配的可玩卡牌。</span>
      )}
      {browse.page?.rows.map((card) => {
        const count = countMap.get(card.printId) ?? 0;
        const addCheck = checkCatalogRowAddable(deck.cards, card, scopedCards);

        return (
          <div
            key={card.printId}
            className="builder-catalog-item"
            onContextMenu={(e) => {
              if (!isMobile && count > 0) {
                e.preventDefault();
                void adjustCard(card.printId, -1);
              }
            }}
          >
            <div className="builder-catalog-art">
              <CatalogPrintTile
                row={card}
                showAvailability={false}
                onOpen={() => setSelection({ row: card, format })}
              />
              <BuilderCardControls
                source="catalog"
                printId={card.printId}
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
  );
}
