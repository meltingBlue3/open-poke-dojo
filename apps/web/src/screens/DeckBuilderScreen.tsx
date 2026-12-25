import "../components/catalogBrowse.css";
import { CatalogSelection } from "../components/CatalogSelection";
import { useDeckBuilderState } from "../components/builder/useDeckBuilderState";
import { prepareBuilder } from "../components/builder/useDeckBuilderState";
import { BuilderEmptyState } from "../components/builder/BuilderEmptyState";
import { BuilderHeader } from "../components/builder/BuilderHeader";
import { BuilderCatalogColumn } from "../components/builder/BuilderCatalogColumn";
import { BuilderDeckColumn } from "../components/builder/BuilderDeckColumn";
import { TestHandModal } from "../components/builder/TestHandModal";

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
    testHandOpen,
    testSession,
  } = model;
  return (
    <div
      style={{
        padding: 0,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <BuilderHeader model={model} />

      {isMobile ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              backgroundColor: "var(--surface)",
              borderRadius: 12,
              padding: 4,
              border: "1px solid var(--line)",
            }}
          >
            <button
              type="button"
              onClick={() => setMobileTab("deck")}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "8px 0",
                backgroundColor: mobileTab === "deck" ? "var(--navy)" : "transparent",
                color: mobileTab === "deck" ? "#ffffff" : "var(--ink2)",
                fontWeight: 800,
                fontSize: 13,
              }}
            >
              当前卡组 ({breakdown.total}/60)
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("catalog")}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "8px 0",
                backgroundColor: mobileTab === "catalog" ? "var(--navy)" : "transparent",
                color: mobileTab === "catalog" ? "#ffffff" : "var(--ink2)",
                fontWeight: 800,
                fontSize: 13,
              }}
            >
              添加卡牌
            </button>
          </div>
          {mobileTab === "deck" ? (
            <BuilderDeckColumn model={model} />
          ) : (
            <BuilderCatalogColumn model={model} />
          )}
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1.15fr) minmax(0, 1fr)",
            gap: 16,
            alignItems: "start",
          }}
        >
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
      {/* Test Hand Simulator Modal */}
      {testHandOpen && testSession && <TestHandModal model={{ ...model, testSession }} />}
    </div>
  );
}
