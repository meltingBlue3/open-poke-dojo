import { CatalogPager } from "../CatalogPrintTile";
import type { BuilderModel } from "./useDeckBuilderState";
import { BuilderCatalogFilters } from "./BuilderCatalogFilters";
import { BuilderCatalogResults } from "./BuilderCatalogResults";

export function BuilderCatalogColumn({ model }: { model: BuilderModel }) {
  const { browse } = model;
  return (
    <section className="builder-panel builder-catalog-panel" aria-label="可玩卡库">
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
