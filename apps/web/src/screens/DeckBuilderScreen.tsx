import "../components/catalogBrowse.css";
import "../components/builder/deckWorkbench.css";
import { UiIcon } from "@open-poke-dojo/ui";
import { CatalogSelection } from "../components/CatalogSelection";
import { DeckCompositionBar } from "../components/DeckCompositionBar";
import { ImportDeckModal } from "../components/ImportDeckModal";
import { ExportDeckModal } from "../components/decks/ExportDeckModal";
import { ConfirmDeleteDeckModal } from "../components/decks/ConfirmDeleteDeckModal";
import {
  useDeckBuilderState,
  prepareBuilder,
  type BuilderModel,
} from "../components/builder/useDeckBuilderState";
import { BuilderEmptyState } from "../components/builder/BuilderEmptyState";
import { BuilderHeader } from "../components/builder/BuilderHeader";
import { BuilderCatalogColumn } from "../components/builder/BuilderCatalogColumn";
import { BuilderDeckColumn } from "../components/builder/BuilderDeckColumn";
import { TestHandModal } from "../components/builder/TestHandModal";

function MobileBuilderContext({ model }: { model: BuilderModel }) {
  const { breakdown, legality, facesReady, openTestHand } = model;
  return (
    <div className="builder-mobile-context" data-testid="builder-mobile-context">
      <div className="builder-mobile-context-top">
        <span className={legality.legal ? "pill pill-ok" : "pill pill-err"}>
          {breakdown.total}/60 · {legality.legal ? "合法" : "需调整"}
        </span>
        <DeckCompositionBar
          pokemon={breakdown.pokemon}
          trainer={breakdown.trainer}
          energy={breakdown.energy}
          total={breakdown.total}
          compact
          showBar={false}
        />
        {legality.legal && (
          <button
            type="button"
            className="btn btn-y btn-xs"
            disabled={!facesReady}
            onClick={() => openTestHand()}
          >
            <UiIcon name="shuffle" size={12} />
            试抽
          </button>
        )}
      </div>
      <DeckCompositionBar
        pokemon={breakdown.pokemon}
        trainer={breakdown.trainer}
        energy={breakdown.energy}
        total={breakdown.total}
        compact
        showLegend={false}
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
    account,
    isMobile,
    isUnsavedDraft,
    format,
    selection,
    dismissSelection,
    mobileTab,
    setMobileTab,
    importOpen,
    setImportOpen,
    exportOpen,
    setExportOpen,
    deleteConfirmOpen,
    setDeleteConfirmOpen,
    deleteDeck,
    setRoute,
    showToast,
    testHandOpen,
    testSession,
  } = model;

  return (
    <div className="builder-workbench" data-testid="builder-workbench">
      <BuilderHeader model={model} />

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
        onClose={() => setImportOpen(false)}
      />
      <ExportDeckModal
        deck={exportOpen ? { name: deck.name, format: deck.format, cards: deck.cards } : null}
        onClose={() => setExportOpen(false)}
      />
      <ConfirmDeleteDeckModal
        deck={!isUnsavedDraft && deleteConfirmOpen ? { id: deck.id, name: deck.name } : null}
        isActive={deck.id === account.defaultDeckId}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          const name = deck.name;
          deleteDeck(deck.id);
          setDeleteConfirmOpen(false);
          showToast(`已删除「${name}」`);
          setRoute("decks");
        }}
      />
    </div>
  );
}
