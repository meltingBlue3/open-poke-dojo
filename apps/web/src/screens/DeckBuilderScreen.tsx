import "../components/catalogBrowse.css";
import "../components/builder/deckWorkbench.css";
import { CatalogSelection } from "../components/CatalogSelection";
import { DeckCompositionBar } from "../components/DeckCompositionBar";
import { ImportDeckModal } from "../components/ImportDeckModal";
import {
  useDeckBuilderState,
  prepareBuilder,
  type BuilderModel,
} from "../components/builder/useDeckBuilderState";
import { BuilderEmptyState } from "../components/builder/BuilderEmptyState";
import { BuilderLeaveDialog } from "../components/builder/BuilderLeaveDialog";
import { BuilderHeader } from "../components/builder/BuilderHeader";
import { BuilderCatalogColumn } from "../components/builder/BuilderCatalogColumn";
import { BuilderDeckColumn } from "../components/builder/BuilderDeckColumn";
import { TestHandModal } from "../components/builder/TestHandModal";

function MobileBuilderContext({ model }: { model: BuilderModel }) {
  const { breakdown } = model;
  return (
    <div className="builder-mobile-context" data-testid="builder-mobile-context">
      <DeckCompositionBar
        pokemon={breakdown.pokemon}
        trainer={breakdown.trainer}
        energy={breakdown.energy}
        total={breakdown.total}
        compact
      />
    </div>
  );
}

export function DeckBuilderScreen() {
  const draft = useDeckBuilderState();
  const { deck, legality, breakdown } = draft;
  if (!deck || !legality || !breakdown) return <BuilderEmptyState model={draft} />;
  const model = prepareBuilder({ ...draft, deck, legality, breakdown });
  const {
    isMobile,
    format,
    selection,
    dismissSelection,
    mobileTab,
    setMobileTab,
    importOpen,
    setImportOpen,
    testHandOpen,
    testSession,
  } = model;

  return (
    <div className="builder-workbench" data-testid="builder-workbench">
      <BuilderHeader model={model} />
      {model.destination && <BuilderLeaveDialog model={model} />}

      {isMobile ? (
        <div className="builder-mobile-body">
          <div className="builder-mobile-tabs" role="tablist" aria-label="构筑视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "deck"}
              className={mobileTab === "deck" ? "deck-subnav-tab is-active" : "deck-subnav-tab"}
              onClick={() => setMobileTab("deck")}
            >
              当前卡组 ({breakdown.total}/60)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "catalog"}
              data-testid="builder-mobile-catalog-tab"
              className={mobileTab === "catalog" ? "deck-subnav-tab is-active" : "deck-subnav-tab"}
              onClick={() => setMobileTab("catalog")}
            >
              添加卡牌
            </button>
          </div>
          {mobileTab === "catalog" && <MobileBuilderContext model={model} />}
          {mobileTab === "deck" ? (
            <BuilderDeckColumn model={model} />
          ) : (
            <BuilderCatalogColumn model={model} />
          )}
        </div>
      ) : (
        <div className="builder-columns">
          <BuilderCatalogColumn model={model} />
          <BuilderDeckColumn model={model} />
        </div>
      )}

      {selection && selection.format === format && (
        <CatalogSelection
          key={selection.row.printId}
          row={selection.row}
          format={format}
          onClose={dismissSelection}
        />
      )}
      {testHandOpen && testSession && <TestHandModal model={{ ...model, testSession }} />}
      <ImportDeckModal
        open={importOpen}
        initialFormat={format}
        onImport={model.patch}
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
}
