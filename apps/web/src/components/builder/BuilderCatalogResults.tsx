import { CatalogPrintTile } from "../CatalogPrintTile";
import { CatalogRecovery } from "../CatalogRecovery";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderCatalogResults({ model }: { model: BuilderModel }) {
  const { isMobile, format, setSelection, breakdown, countMap, browse, adjustCard } = model;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(4, minmax(0, 1fr))",
        gap: 10,
        maxHeight: isMobile ? "none" : "66vh",
        overflowY: "auto",
        paddingRight: 2,
      }}
    >
      {browse.error != null && (
        <div role="alert">
          <CatalogRecovery error={browse.error} retry={browse.retry} />
        </div>
      )}
      {!browse.page && !browse.error && <span role="status">正在加载可玩卡牌…</span>}
      {browse.page?.total === 0 && <span>没有匹配的可玩卡牌。</span>}
      {browse.page?.rows.map((card) => {
        const count = countMap.get(card.printId) ?? 0;

        return (
          <div key={card.printId} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <div style={{ position: "relative" }}>
              <CatalogPrintTile
                row={card}
                showAvailability={false}
                onOpen={() => setSelection({ row: card, format })}
              />
              {count > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 4,
                    right: 4,
                    backgroundColor: "var(--blue)",
                    color: "#ffffff",
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: "1px 6px",
                    borderRadius: 999,
                  }}
                >
                  ×{count}
                </span>
              )}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 4,
              }}
            >
              <button
                type="button"
                aria-label={`减少 ${card.name}`}
                disabled={count === 0}
                onClick={() => adjustCard(card.printId, -1)}
                style={{
                  flex: 1,
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                  padding: "4px 0",
                  backgroundColor: "var(--surface2)",
                  cursor: count > 0 ? "pointer" : "not-allowed",
                }}
              >
                -
              </button>
              <button
                type="button"
                aria-label={`添加 ${card.name}`}
                data-testid={"catalog-add-" + card.printId}
                disabled={breakdown.total >= 60}
                onClick={() => adjustCard(card.printId, 1)}
                style={{
                  flex: 1,
                  border: "none",
                  borderRadius: 8,
                  padding: "4px 0",
                  backgroundColor: "var(--navy)",
                  color: "#ffffff",
                  fontWeight: 800,
                  cursor: breakdown.total < 60 ? "pointer" : "not-allowed",
                }}
              >
                +
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
