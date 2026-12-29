import { EnergyIcon, getAttributeMeta } from "@open-poke-dojo/ui";
import type {
  EnergyKindFilter,
  PokemonStageFilter,
  TrainerSubtypeFilter,
} from "../../services/catalogBrowse";
import { POKEMON_ATTR_CODES } from "../../utils/deckBuilderUtils";
import type { BuilderModel } from "./useDeckBuilderState";

const STAGE_OPTIONS: readonly { id: PokemonStageFilter | undefined; label: string }[] = [
  { id: undefined, label: "全部阶段" },
  { id: "basic", label: "基础" },
  { id: "stage1", label: "1阶" },
  { id: "stage2", label: "2阶" },
  { id: "vstar", label: "VSTAR" },
  { id: "vmax", label: "VMAX" },
];

const SUBTYPE_OPTIONS: readonly { id: TrainerSubtypeFilter | undefined; label: string }[] = [
  { id: undefined, label: "全部" },
  { id: "supporter", label: "支援者" },
  { id: "item", label: "物品" },
  { id: "pokemon_tool", label: "道具" },
  { id: "stadium", label: "竞技场" },
];

const ENERGY_KIND_OPTIONS: readonly { id: EnergyKindFilter | undefined; label: string }[] = [
  { id: undefined, label: "全部" },
  { id: "basic", label: "基本能量" },
  { id: "special", label: "特殊能量" },
];

function ContextualCategoryFacets({ model }: { model: BuilderModel }) {
  const {
    catFilter,
    attributes,
    setAttributes,
    stage,
    setStage,
    subtype,
    setSubtype,
    energyKind,
    setEnergyKind,
  } = model;

  if (catFilter === "pokemon") {
    const toggleAttr = (code: number) =>
      setAttributes((prev) =>
        prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
      );
    return (
      <div className="builder-facet-block" data-testid="builder-pokemon-facets">
        <div className="builder-attr-strip" role="group" aria-label="宝可梦属性（多选）">
          {POKEMON_ATTR_CODES.map((code) => {
            const pressed = attributes.includes(code);
            return (
              <button
                key={code}
                type="button"
                className={pressed ? "builder-attr-btn is-active" : "builder-attr-btn"}
                aria-label={getAttributeMeta(code).label}
                aria-pressed={pressed}
                data-testid={`builder-attr-${code}`}
                onClick={() => toggleAttr(code)}
              >
                <EnergyIcon code={code} size={18} />
              </button>
            );
          })}
        </div>
        <div className="builder-chip-row" role="group" aria-label="宝可梦阶段">
          {STAGE_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              aria-pressed={stage === opt.id}
              data-testid={`builder-stage-${opt.id ?? "all"}`}
              className={stage === opt.id ? "deck-chip-btn is-active" : "deck-chip-btn"}
              onClick={() => setStage(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (catFilter === "trainer") {
    return (
      <div
        className="builder-chip-row"
        role="group"
        aria-label="训练家子类型"
        data-testid="builder-trainer-facets"
      >
        {SUBTYPE_OPTIONS.map((opt) => (
          <button
            key={opt.label}
            type="button"
            aria-pressed={subtype === opt.id}
            data-testid={`builder-subtype-${opt.id ?? "all"}`}
            className={subtype === opt.id ? "deck-chip-btn is-active" : "deck-chip-btn"}
            onClick={() => setSubtype(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    );
  }
  if (catFilter === "energy") {
    return (
      <div
        className="builder-chip-row"
        role="group"
        aria-label="能量类型"
        data-testid="builder-energy-facets"
      >
        {ENERGY_KIND_OPTIONS.map((opt) => (
          <button
            key={opt.label}
            type="button"
            aria-pressed={energyKind === opt.id}
            data-testid={`builder-energy-${opt.id ?? "all"}`}
            className={energyKind === opt.id ? "deck-chip-btn is-active" : "deck-chip-btn"}
            onClick={() => setEnergyKind(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    );
  }
  return null;
}

export function BuilderCatalogFilters({ model }: { model: BuilderModel }) {
  const {
    search,
    setSearch,
    catFilter,
    setCatFilter,
    attributes,
    setAttributes,
    subtype,
    setSubtype,
    stage,
    setStage,
    energyKind,
    setEnergyKind,
  } = model;

  const hasFacet = Boolean(
    catFilter !== "all" || attributes.length || subtype || stage || energyKind,
  );

  const selectCategory = (next: "all" | "pokemon" | "trainer" | "energy") => {
    setCatFilter(next);
    if (next !== "pokemon") {
      setAttributes([]);
      setStage(undefined);
    }
    if (next !== "trainer") setSubtype(undefined);
    if (next !== "energy") setEnergyKind(undefined);
  };

  const resetFacets = () => {
    setCatFilter("all");
    setAttributes([]);
    setSubtype(undefined);
    setStage(undefined);
    setEnergyKind(undefined);
  };

  return (
    <div className="builder-filters">
      <div className="builder-filter-row">
        <input
          type="search"
          className="field-control field-control-compact field-control-muted builder-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="搜索此赛制可用卡牌"
          maxLength={160}
          placeholder="搜索卡名、系列或编号…"
        />
        <div className="builder-cat-group" role="group" aria-label="卡牌类别">
          {(
            [
              { id: "all", label: "全部" },
              { id: "pokemon", label: "宝可梦" },
              { id: "trainer", label: "训练家" },
              { id: "energy", label: "能量" },
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              data-testid={`builder-cat-${c.id}`}
              aria-pressed={catFilter === c.id}
              className={catFilter === c.id ? "deck-chip-btn is-active" : "deck-chip-btn"}
              onClick={() => selectCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <ContextualCategoryFacets model={model} />

      {hasFacet && (
        <button
          type="button"
          className="builder-reset-link"
          data-testid="builder-reset-filters-btn"
          onClick={resetFacets}
        >
          重置
        </button>
      )}
    </div>
  );
}
