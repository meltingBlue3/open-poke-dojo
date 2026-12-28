import { UiIcon } from "@open-poke-dojo/ui";
import { EmptyState } from "../EmptyState";
import type { DeckSortMode } from "../../utils/deckBuilderUtils";
import type { BuilderModel } from "./useDeckBuilderState";
import { BuilderDeckGrid } from "./BuilderDeckGrid";
import { BuilderDeckList } from "./BuilderDeckList";
import { BuilderValidation } from "./BuilderValidation";

const SORT_OPTIONS: readonly { id: DeckSortMode; label: string }[] = [
  { id: "structure", label: "默认结构" },
  { id: "hp", label: "按 HP" },
  { id: "count", label: "按数量" },
  { id: "name", label: "按名称" },
];

export function BuilderDeckColumn({ model }: { model: BuilderModel }) {
  const {
    isMobile,
    deck,
    facesReady,
    breakdown,
    setMobileTab,
    setImportOpen,
    jumpToCatalogPreset,
    viewMode,
    setViewMode,
    sortMode,
    setSortMode,
  } = model;

  return (
    <section className="builder-panel builder-deck-panel" aria-label="当前卡组">
      <div className="builder-deck-toolbar">
        <div className="builder-deck-count">
          <b>{breakdown.total}</b>
          <span>/ 60 张</span>
        </div>

        <div className="builder-deck-tools">
          <div className="builder-sort-group" role="group" aria-label="卡组排序">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={sortMode === opt.id}
                data-testid={`builder-sort-${opt.id}`}
                className={sortMode === opt.id ? "deck-chip-btn is-active" : "deck-chip-btn"}
                onClick={() => setSortMode(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="builder-view-toggle" role="group" aria-label="视图切换">
            <button
              type="button"
              className={viewMode === "grid" ? "deck-chip-btn is-active" : "deck-chip-btn"}
              aria-pressed={viewMode === "grid"}
              aria-label="卡面网格视图"
              data-testid="builder-view-grid"
              onClick={() => setViewMode("grid")}
            >
              <UiIcon name="grid" size={14} />
            </button>
            <button
              type="button"
              className={viewMode === "list" ? "deck-chip-btn is-active" : "deck-chip-btn"}
              aria-pressed={viewMode === "list"}
              aria-label="清单视图"
              data-testid="builder-view-list"
              onClick={() => setViewMode("list")}
            >
              <UiIcon name="list" size={14} />
            </button>
          </div>
        </div>
      </div>

      <BuilderValidation model={model} />

      <div className="builder-deck-scroll">
        {deck.cards.length === 0 ? (
          <EmptyState
            compact
            testId="builder-draft-empty-state"
            icon="plus"
            title="当前卡组为空（0/60）"
            description={
              isMobile
                ? "切换到「添加卡牌」挑选宝可梦、训练家与能量，或直接导入卡表起步。"
                : "在左侧卡库点击 + 加卡（首次加卡自动保存），或使用下方快捷起步。"
            }
            actions={[
              ...(isMobile
                ? [
                    {
                      label: "前往添加卡牌",
                      icon: "plus" as const,
                      testId: "builder-mobile-goto-catalog-btn",
                      onClick: () => setMobileTab("catalog"),
                    },
                  ]
                : []),
              {
                label: "挑基础宝可梦",
                variant: isMobile ? ("ghost" as const) : ("primary" as const),
                testId: "builder-starter-basic-btn",
                onClick: () => jumpToCatalogPreset("basic_pokemon"),
              },
              {
                label: "添基本能量",
                variant: "ghost",
                testId: "builder-starter-energy-btn",
                onClick: () => jumpToCatalogPreset("basic_energy"),
              },
              {
                label: "导入卡表",
                variant: "secondary",
                icon: "import",
                testId: "builder-starter-import-btn",
                onClick: () => setImportOpen(true),
              },
            ]}
          />
        ) : !facesReady ? (
          <p role="status" className="builder-grid-status">
            等待卡组资料…
          </p>
        ) : viewMode === "grid" ? (
          <BuilderDeckGrid model={model} />
        ) : (
          <BuilderDeckList model={model} />
        )}
      </div>
    </section>
  );
}
