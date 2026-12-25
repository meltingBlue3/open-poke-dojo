import { CatalogPager } from "../CatalogPrintTile";
import type { BuilderModel } from "./useDeckBuilderState";
import { BuilderCatalogFilters } from "./BuilderCatalogFilters";
import { BuilderCatalogResults } from "./BuilderCatalogResults";

export function BuilderCatalogColumn({ model }: { model: BuilderModel }) {
  const { browse } = model;
  return (
    <section
      style={{
        backgroundColor: "var(--surface)",
        borderRadius: 18,
        border: "1px solid var(--line)",
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <BuilderCatalogFilters model={model} />
      <BuilderCatalogResults model={model} />
      <CatalogPager
        prefix="builder"
        page={browse.page}
        index={browse.index}
        previous={browse.previous}
        next={browse.next}
      />
    </section>
  );
}
