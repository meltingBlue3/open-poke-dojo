import { useCallback, useId, useMemo, useRef, useState } from "react";
import type { Format } from "@open-poke-dojo/cards";
import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { AnchoredPopover, UiIcon } from "@open-poke-dojo/ui";
import { CatalogPager, CatalogPrintTile } from "../components/CatalogPrintTile";
import { CatalogRecovery } from "../components/CatalogRecovery";
import { CatalogSelection } from "../components/CatalogSelection";
import { FormatPicker } from "../components/FormatPicker";
import { DeckCenterSubNav } from "../components/decks/DeckCenterSubNav";
import {
  GalleryActiveChips,
  GalleryFilterBody,
  GalleryMobileFilterDrawer,
  type GalleryFilterState,
} from "../components/gallery/GalleryFilterPanel";
import "../components/catalogBrowse.css";
import { useIsMobile } from "../hooks/useViewport";
import { useBrowseSearch, useCatalogBrowse } from "../services/catalogBrowse";
import { useDojoStore } from "../services/dojoStore";
import { defaultPublicFormat } from "../utils/deckBuilderUtils";

const AVAILABILITY_SCOPES = [
  { id: "all", label: "全图鉴" },
  { id: "playable", label: "此赛制可玩" },
  { id: "catalog_only", label: "仅图鉴" },
] as const;

export function GalleryScreen() {
  const isMobile = useIsMobile();
  const dragSensitivity = useDojoStore((s) => s.account.settings.dragSensitivity);
  const defaultFilter = useMemo<GalleryFilterState>(
    () => ({ format: defaultPublicFormat(), category: "all", attributes: [] }),
    [],
  );

  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState<GalleryFilterState>(defaultFilter);
  const [draft, setDraft] = useState<GalleryFilterState>(defaultFilter);
  const [availability, setAvailability] = useState<"all" | "playable" | "catalog_only">("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [selection, setSelection] = useState<{
    row: PublicCatalogBrowseRow;
    format: Format;
  } | null>(null);

  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const filterPopoverId = useId();
  const dismissSelection = useCallback(() => setSelection(null), []);
  const { q, settled } = useBrowseSearch(search);

  const appliedQuery = useCatalogBrowse({ ...applied, q, availability }, settled);
  const sameDraft =
    draft.format === applied.format &&
    draft.category === applied.category &&
    draft.attributes.length === applied.attributes.length &&
    draft.attributes.every((code) => applied.attributes.includes(code));
  const draftQuery = useCatalogBrowse(
    { ...draft, q, availability },
    filterOpen && !sameDraft && settled,
    true,
  );

  const discardAndClose = useCallback(() => {
    setDraft(applied);
    setFilterOpen(false);
  }, [applied]);

  const openFilterPanel = () => {
    setDraft(applied);
    setFilterOpen(true);
  };

  const handleQuickFormatChange = (format: Format) => {
    dismissSelection();
    setApplied((prev) => ({ ...prev, format }));
    setDraft((prev) => ({ ...prev, format }));
  };

  const setDraftCategory = (category: GalleryFilterState["category"]) => {
    setDraft((prev) => ({
      ...prev,
      category,
      attributes: category === "pokemon" ? prev.attributes : [],
    }));
  };

  const toggleDraftAttr = (code: number) => {
    setDraft((prev) => ({
      ...prev,
      attributes: prev.attributes.includes(code)
        ? prev.attributes.filter((c) => c !== code)
        : [...prev.attributes, code],
    }));
  };

  const preview = sameDraft ? appliedQuery : draftQuery;
  const draftPreviewCount = preview.page?.total;
  const activeConditionCount =
    (applied.format !== defaultFilter.format ? 1 : 0) +
    (applied.category !== "all" ? 1 : 0) +
    applied.attributes.length;

  const filterBody = (
    <GalleryFilterBody
      draft={draft}
      onFormatChange={(format) => setDraft((prev) => ({ ...prev, format }))}
      onCategoryChange={setDraftCategory}
      onToggleAttribute={toggleDraftAttr}
      onReset={() => setDraft(defaultFilter)}
      onApply={() => {
        dismissSelection();
        setApplied(draft);
        setFilterOpen(false);
      }}
      onClose={discardAndClose}
      previewCount={draftPreviewCount}
      previewError={preview.error}
      onRetryPreview={preview.retry}
    />
  );

  return (
    <div className="decks-page gallery-page">
      <header className="decks-header gallery-header">
        <DeckCenterSubNav active="gallery" />
      </header>

      <section className="gallery-toolbar" aria-label="图鉴搜索与筛选">
        <div className="gallery-search-row">
          <div className="gallery-search-box">
            <span className="gallery-search-icon" aria-hidden="true">
              <UiIcon name="search" size={16} />
            </span>
            <input
              type="text"
              className="field-control gallery-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="搜索卡牌"
              maxLength={160}
              placeholder="搜索卡名、系列或编号…"
            />
            {search && (
              <button
                type="button"
                className="gallery-search-clear"
                aria-label="清空搜索词"
                onClick={() => setSearch("")}
              >
                <UiIcon name="close" size={14} />
              </button>
            )}
          </div>

          <button
            ref={filterBtnRef}
            type="button"
            className={
              activeConditionCount > 0 ? "gallery-filter-btn is-active" : "gallery-filter-btn"
            }
            data-testid="gallery-filter-btn"
            aria-expanded={filterOpen}
            aria-controls={!isMobile && filterOpen ? filterPopoverId : undefined}
            onClick={() => (filterOpen ? discardAndClose() : openFilterPanel())}
          >
            <UiIcon name="filter" size={15} />
            <span>筛选</span>
            {activeConditionCount > 0 && (
              <span className="gallery-filter-badge" data-testid="filter-active-badge">
                {activeConditionCount}
              </span>
            )}
          </button>

          <AnchoredPopover
            open={!isMobile && filterOpen}
            anchorRef={filterBtnRef}
            onClose={discardAndClose}
            id={filterPopoverId}
            ariaLabel="筛选卡牌"
            data-testid="gallery-filter-popover"
            className="gallery-filter-popover"
            align="end"
            offset={8}
            matchAnchorWidth={false}
            backdrop
            closeOnFocusOutside={false}
            zIndex="var(--z-popover)"
          >
            {filterBody}
          </AnchoredPopover>
        </div>

        <div className="gallery-controls-row">
          <div className="print-availability" role="group" aria-label="图鉴展示范围">
            {AVAILABILITY_SCOPES.map((scope) => (
              <button
                key={scope.id}
                type="button"
                className="gallery-scope-btn"
                aria-pressed={availability === scope.id}
                data-testid={"gallery-scope-" + scope.id}
                onClick={() => {
                  dismissSelection();
                  setAvailability(scope.id);
                }}
              >
                {scope.label}
              </button>
            ))}
          </div>

          <div className="gallery-format-quick" data-testid="gallery-format-label">
            <FormatPicker
              prefix="gallery-format"
              value={applied.format}
              onChange={handleQuickFormatChange}
              compact
              ariaLabel="快捷切换图鉴赛制"
            />
          </div>
        </div>
      </section>

      {activeConditionCount > 0 && (
        <GalleryActiveChips
          applied={applied}
          defaultFormat={defaultFilter.format}
          onClearFormat={() => handleQuickFormatChange(defaultFilter.format)}
          onClearCategory={() =>
            setApplied((prev) => ({ ...prev, category: "all", attributes: [] }))
          }
          onRemoveAttribute={(code) =>
            setApplied((prev) => ({
              ...prev,
              attributes: prev.attributes.filter((c) => c !== code),
            }))
          }
          onClearAll={() => {
            dismissSelection();
            setApplied(defaultFilter);
            setDraft(defaultFilter);
          }}
        />
      )}

      <div className="gallery-status-bar">
        {appliedQuery.error != null ? (
          <span role="alert">
            <CatalogRecovery error={appliedQuery.error} retry={appliedQuery.retry} />
          </span>
        ) : appliedQuery.page ? (
          <span className="gallery-result-meta">
            共 <strong data-testid="gallery-result-count">{appliedQuery.page.total}</strong> 个印刷
          </span>
        ) : (
          <span role="status" className="gallery-result-meta">
            正在加载当前赛制…
          </span>
        )}
      </div>

      <div
        data-testid="gallery-card-grid"
        className={isMobile ? "gallery-card-grid is-mobile" : "gallery-card-grid"}
      >
        {appliedQuery.page?.rows.map((row) => (
          <CatalogPrintTile
            key={row.printId}
            row={row}
            onOpen={() => setSelection({ row, format: applied.format })}
          />
        ))}
        {appliedQuery.page?.total === 0 && (
          <div className="gallery-empty-hint">没有匹配的卡牌。</div>
        )}
      </div>

      <CatalogPager
        prefix="gallery"
        page={appliedQuery.page}
        index={appliedQuery.index}
        previous={appliedQuery.previous}
        next={appliedQuery.next}
      />

      {selection && selection.format === applied.format && (
        <CatalogSelection
          key={selection.row.printId}
          row={selection.row}
          format={applied.format}
          onClose={dismissSelection}
        />
      )}

      <GalleryMobileFilterDrawer
        open={isMobile && filterOpen}
        dragSensitivity={dragSensitivity}
        onClose={discardAndClose}
      >
        {filterBody}
      </GalleryMobileFilterDrawer>
    </div>
  );
}
