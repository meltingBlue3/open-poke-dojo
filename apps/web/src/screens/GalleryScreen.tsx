import { FormatPicker } from "../components/FormatPicker";
import { CatalogRecovery } from "../components/CatalogRecovery";
import { useDrawerSwipe } from "../hooks/useDrawerSwipe";
import { CatalogPrintTile, CatalogPager } from "../components/CatalogPrintTile";
import { CatalogSelection } from "../components/CatalogSelection";
import "../components/catalogBrowse.css";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Format } from "@open-poke-dojo/cards";
import { AnchoredPopover, ATTRIBUTE_META, EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useBrowseSearch, useCatalogBrowse } from "../services/catalogBrowse";
import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { useIsMobile } from "../hooks/useViewport";
import { DeckCenterSubNav } from "./DecksScreen";
import { catalog as activeCatalog } from "../services/catalog";
import { formatLabel } from "../utils/deckHelpers";

interface GalleryFilterState {
  format: Format;
  category: "all" | "pokemon" | "trainer" | "energy";
  attributes: number[];
}

const DEFAULT_FILTER: GalleryFilterState = {
  format: activeCatalog.formats[0]!,
  category: "all",
  attributes: [],
};

const POKEMON_ATTR_CODES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11] as const;

export function GalleryScreen() {
  const isMobile = useIsMobile();
  const dragSensitivity = useDojoStore((s) => s.account.settings.dragSensitivity);

  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState<GalleryFilterState>(DEFAULT_FILTER);
  const [availability, setAvailability] = useState<"all" | "playable" | "catalog_only">("all");
  const [selection, setSelection] = useState<{
    row: PublicCatalogBrowseRow;
    format: Format;
  } | null>(null);
  const dismissSelection = useCallback(() => setSelection(null), []);
  const { q, settled } = useBrowseSearch(search);
  const appliedQuery = useCatalogBrowse({ ...applied, q, availability }, settled);
  const [draft, setDraft] = useState<GalleryFilterState>(DEFAULT_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const filterPopoverId = useId();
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
  const drawer = useDrawerSwipe(() => discardAndClose(), dragSensitivity);

  // Close without confirming discards draft
  const discardAndClose = useCallback(() => {
    setDraft(applied);
    setFilterOpen(false);
  }, [applied]);

  useEffect(() => {
    if (!filterOpen || !isMobile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") discardAndClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filterOpen, isMobile, discardAndClose]);

  const openFilterPanel = () => {
    setDraft(applied);
    setFilterOpen(true);
  };

  const setDraftCategory = (category: GalleryFilterState["category"]) => {
    setDraft((prev) => ({
      ...prev,
      category,
      // Switching away from pokemon automatically clears & collapses attributes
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

  const draftPreviewCount = sameDraft ? appliedQuery.page?.total : draftQuery.page?.total;
  const preview = sameDraft ? appliedQuery : draftQuery;
  const activeConditionCount =
    (applied.format !== DEFAULT_FILTER.format ? 1 : 0) +
    (applied.category !== "all" ? 1 : 0) +
    applied.attributes.length;

  const renderFilterBody = () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>筛选卡牌</h3>
        <button
          type="button"
          data-testid="filter-close-btn"
          onClick={discardAndClose}
          aria-label="关闭筛选并丢弃草稿"
          style={{ border: "none", background: "none", cursor: "pointer", color: "var(--ink2)" }}
        >
          <UiIcon name="close" size={18} />
        </button>
      </div>

      <FormatPicker
        prefix="filter-format"
        value={draft.format}
        onChange={(format) => setDraft((prev) => ({ ...prev, format }))}
      />
      {/* Category */}
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--ink2)", marginBottom: 8 }}>
          卡牌类型
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
          {(
            [
              { id: "all", label: "全部" },
              { id: "pokemon", label: "宝可梦" },
              { id: "trainer", label: "训练家" },
              { id: "energy", label: "能量" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`filter-cat-${opt.id}`}
              onClick={() => setDraftCategory(opt.id)}
              style={{
                border:
                  draft.category === opt.id ? "2px solid var(--navy)" : "1px solid var(--line)",
                borderRadius: 10,
                padding: "7px 6px",
                backgroundColor: draft.category === opt.id ? "var(--navy)" : "var(--surface2)",
                color: draft.category === opt.id ? "#ffffff" : "var(--navy)",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dynamic Pokémon-only Attribute Section */}
      {draft.category === "pokemon" && (
        <div data-testid="filter-pokemon-attributes">
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--ink2)", marginBottom: 8 }}>
            宝可梦属性（多选）
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
            {POKEMON_ATTR_CODES.map((code) => {
              const meta = ATTRIBUTE_META[code]!;
              const picked = draft.attributes.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  data-testid={`filter-attr-${code}`}
                  onClick={() => toggleDraftAttr(code)}
                  style={{
                    border: picked ? `2px solid ${meta.hex}` : "1px solid var(--line)",
                    borderRadius: 10,
                    padding: "6px 4px",
                    backgroundColor: picked ? meta.lightHex : "var(--surface2)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                    cursor: "pointer",
                  }}
                >
                  <EnergyIcon code={code} size={18} />
                  <span style={{ fontSize: 11, fontWeight: 700, color: "var(--navy)" }}>
                    {meta.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {preview.error != null && (
        <div role="alert">
          <CatalogRecovery error={preview.error} retry={preview.retry} />
        </div>
      )}
      {/* Footer Actions */}
      <div style={{ display: "flex", gap: 8, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
        <button
          type="button"
          data-testid="filter-reset-btn"
          onClick={() => setDraft(DEFAULT_FILTER)}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 11,
            padding: "9px 14px",
            backgroundColor: "var(--surface)",
            color: "var(--navy)",
            fontWeight: 700,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          重置
        </button>
        <button
          type="button"
          data-testid="filter-apply-btn"
          disabled={draftPreviewCount === undefined}
          onClick={() => {
            setApplied(draft);
            setFilterOpen(false);
          }}
          style={{
            flex: 1,
            border: "none",
            borderRadius: 11,
            padding: "9px 16px",
            backgroundColor: "var(--yellow)",
            color: "var(--navy)",
            fontWeight: 900,
            fontSize: 13.5,
            cursor: "pointer",
          }}
        >
          {draftPreviewCount !== undefined ? `确认应用 (${draftPreviewCount})` : "载入中…"}
        </button>
      </div>
    </div>
  );

  return (
    <div
      style={{
        padding: 0,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div>
          <div style={{ marginTop: 0 }}>
            <DeckCenterSubNav active="gallery" />
          </div>
        </div>
      </header>

      {/* Search + Unified Filter Trigger */}
      <div style={{ position: "relative", display: "flex", gap: 10, marginBottom: 12 }}>
        <div style={{ flex: 1, position: "relative" }}>
          <input
            type="text"
            className="field-control field-control-lg"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="搜索卡牌"
            maxLength={160}
            placeholder="搜索卡名、系列或编号…"
            style={{ width: "100%", borderRadius: 13 }}
          />
        </div>

        <button
          ref={filterBtnRef}
          type="button"
          data-testid="gallery-filter-btn"
          aria-expanded={filterOpen}
          aria-controls={!isMobile && filterOpen ? filterPopoverId : undefined}
          onClick={() => (filterOpen ? discardAndClose() : openFilterPanel())}
          style={{
            border: activeConditionCount > 0 ? "2px solid var(--navy)" : "1.5px solid var(--line)",
            borderRadius: 13,
            padding: "0 16px",
            backgroundColor: activeConditionCount > 0 ? "var(--navy)" : "var(--surface)",
            color: activeConditionCount > 0 ? "#ffffff" : "var(--navy)",
            fontSize: 13.5,
            fontWeight: 800,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
          }}
        >
          <UiIcon name="filter" size={16} />
          <span>筛选</span>
          {activeConditionCount > 0 && (
            <span
              data-testid="filter-active-badge"
              style={{
                backgroundColor: "var(--yellow)",
                color: "var(--navy)",
                borderRadius: 999,
                padding: "1px 7px",
                fontSize: 11,
                fontWeight: 900,
              }}
            >
              {activeConditionCount}
            </span>
          )}
        </button>

        {/* Desktop Popover Filter Panel (portaled via AnchoredPopover) */}
        <AnchoredPopover
          open={!isMobile && filterOpen}
          anchorRef={filterBtnRef}
          onClose={discardAndClose}
          id={filterPopoverId}
          ariaLabel="筛选卡牌"
          data-testid="gallery-filter-popover"
          align="end"
          offset={8}
          matchAnchorWidth={false}
          backdrop
          closeOnFocusOutside={false}
          zIndex="var(--z-popover)"
          style={{
            width: "min(410px, calc(100vw - 24px))",
            maxHeight: "65dvh",
            overflowY: "auto",
            backgroundColor: "var(--surface)",
            borderRadius: 18,
            padding: 18,
            boxShadow: "0 20px 50px rgba(27,42,74,0.2)",
            border: "1px solid var(--line)",
          }}
        >
          {renderFilterBody()}
        </AnchoredPopover>
      </div>

      <div
        data-testid="gallery-format-label"
        style={{ fontSize: 12, color: "var(--ink2)", marginBottom: 8 }}
      >
        当前赛制：{formatLabel(applied.format)}
      </div>
      <div className="print-availability" role="group" aria-label="图鉴展示范围">
        {(
          [
            ["all", "全图鉴"],
            ["playable", "此赛制可玩"],
            ["catalog_only", "仅图鉴"],
          ] as const
        ).map(([id, label]) => (
          <button
            type="button"
            className="btn btn-line btn-sm"
            key={id}
            aria-pressed={availability === id}
            data-testid={"gallery-scope-" + id}
            onClick={() => {
              dismissSelection();
              setAvailability(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Removable Active Filter Chips + Clear All */}
      {activeConditionCount > 0 && (
        <div
          data-testid="gallery-active-chips"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
            marginBottom: 14,
          }}
        >
          {applied.format !== DEFAULT_FILTER.format && (
            <button
              type="button"
              onClick={() => setApplied((prev) => ({ ...prev, format: DEFAULT_FILTER.format }))}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 999,
                padding: "4px 10px",
                backgroundColor: "var(--surface)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              {formatLabel(applied.format)}
              <UiIcon name="close" size={12} />
            </button>
          )}
          {applied.category !== "all" && (
            <button
              type="button"
              onClick={() => setApplied((prev) => ({ ...prev, category: "all", attributes: [] }))}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 999,
                padding: "4px 10px",
                backgroundColor: "var(--surface)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              {applied.category === "pokemon"
                ? "宝可梦"
                : applied.category === "trainer"
                  ? "训练家"
                  : "能量"}
              <UiIcon name="close" size={12} />
            </button>
          )}
          {applied.attributes.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() =>
                setApplied((prev) => ({
                  ...prev,
                  attributes: prev.attributes.filter((c) => c !== code),
                }))
              }
              style={{
                border: "1px solid var(--line)",
                borderRadius: 999,
                padding: "4px 10px",
                backgroundColor: "var(--surface)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <EnergyIcon code={code} size={13} />
              {ATTRIBUTE_META[code]?.label}
              <UiIcon name="close" size={12} />
            </button>
          ))}
          <button
            type="button"
            data-testid="filter-clear-all-btn"
            onClick={() => setApplied(DEFAULT_FILTER)}
            style={{
              border: "none",
              background: "none",
              color: "var(--coral-d)",
              fontSize: 12,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            清除全部
          </button>
        </div>
      )}

      {/* Card Grid */}
      <div style={{ fontSize: 12.5, color: "var(--ink2)", fontWeight: 700, marginBottom: 10 }}>
        {appliedQuery.error != null ? (
          <span role="alert">
            <CatalogRecovery error={appliedQuery.error} retry={appliedQuery.retry} />
          </span>
        ) : appliedQuery.page ? (
          <>
            <span data-testid="gallery-result-count">{appliedQuery.page.total}</span> 个印刷
          </>
        ) : (
          <span role="status">正在加载当前赛制…</span>
        )}
      </div>
      <div
        data-testid="gallery-card-grid"
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(6, minmax(0, 1fr))",
          gap: isMobile ? 7 : 11,
        }}
      >
        {appliedQuery.page?.rows.map((row) => (
          <CatalogPrintTile
            key={row.printId}
            row={row}
            onOpen={() => setSelection({ row, format: applied.format })}
          />
        ))}
        {appliedQuery.page?.total === 0 && <span>没有匹配的卡牌。</span>}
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
      {/* Mobile Right Slide-out Filter Drawer */}
      {isMobile && filterOpen && (
        <div
          onClick={discardAndClose}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: "var(--z-drawer)",
            backgroundColor: "rgba(15,25,45,var(--shade,.48))",
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <div
            data-testid="gallery-filter-drawer"
            onClick={(e) => e.stopPropagation()}
            {...drawer}
            style={{
              width: "88%",
              maxWidth: 360,
              height: "100%",
              backgroundColor: "var(--surface)",
              padding: 18,
              overflowY: "auto",
            }}
          >
            {renderFilterBody()}
          </div>
        </div>
      )}
    </div>
  );
}
