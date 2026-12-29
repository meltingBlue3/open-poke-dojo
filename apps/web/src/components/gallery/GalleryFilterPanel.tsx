import { useEffect, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Format } from "@open-poke-dojo/cards";
import { ATTRIBUTE_META, EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import { useDrawerSwipe } from "../../hooks/useDrawerSwipe";
import { POKEMON_ATTR_CODES } from "../../utils/deckBuilderUtils";
import { formatLabel } from "../../utils/deckHelpers";
import { CatalogRecovery } from "../CatalogRecovery";
import { FormatPicker } from "../FormatPicker";

export interface GalleryFilterState {
  format: Format;
  category: "all" | "pokemon" | "trainer" | "energy";
  attributes: number[];
}

const CATEGORY_OPTIONS = [
  { id: "all", label: "全部" },
  { id: "pokemon", label: "宝可梦" },
  { id: "trainer", label: "训练家" },
  { id: "energy", label: "能量" },
] as const;

export function GalleryFilterBody({
  draft,
  onFormatChange,
  onCategoryChange,
  onToggleAttribute,
  onReset,
  onApply,
  onClose,
  previewCount,
  previewError,
  onRetryPreview,
}: {
  draft: GalleryFilterState;
  onFormatChange: (format: Format) => void;
  onCategoryChange: (category: GalleryFilterState["category"]) => void;
  onToggleAttribute: (code: number) => void;
  onReset: () => void;
  onApply: () => void;
  onClose: () => void;
  previewCount: number | undefined;
  previewError: unknown;
  onRetryPreview: () => void;
}) {
  return (
    <div className="gallery-filter-body">
      <div className="gallery-filter-head">
        <h3>筛选卡牌</h3>
        <button
          type="button"
          className="gallery-icon-close"
          data-testid="filter-close-btn"
          onClick={onClose}
          aria-label="关闭筛选并丢弃草稿"
        >
          <UiIcon name="close" size={18} />
        </button>
      </div>

      <div className="gallery-filter-section">
        <FormatPicker prefix="filter-format" value={draft.format} onChange={onFormatChange} />
      </div>

      <div className="gallery-filter-section">
        <div className="gallery-filter-label">卡牌类型</div>
        <div className="gallery-cat-grid">
          {CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={
                draft.category === opt.id ? "gallery-cat-btn is-active" : "gallery-cat-btn"
              }
              data-testid={`filter-cat-${opt.id}`}
              aria-pressed={draft.category === opt.id}
              onClick={() => onCategoryChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {draft.category === "pokemon" && (
        <div className="gallery-filter-section" data-testid="filter-pokemon-attributes">
          <div className="gallery-filter-label">宝可梦属性（多选）</div>
          <div className="gallery-attr-grid">
            {POKEMON_ATTR_CODES.map((code) => {
              const meta = ATTRIBUTE_META[code]!;
              const picked = draft.attributes.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  className={picked ? "gallery-attr-btn is-active" : "gallery-attr-btn"}
                  data-testid={`filter-attr-${code}`}
                  aria-pressed={picked}
                  onClick={() => onToggleAttribute(code)}
                  style={
                    {
                      "--attr-hex": meta.hex,
                      "--attr-light": meta.lightHex,
                    } as CSSProperties
                  }
                >
                  <EnergyIcon code={code} size={18} />
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {previewError != null && (
        <div role="alert">
          <CatalogRecovery error={previewError} retry={onRetryPreview} />
        </div>
      )}

      <div className="gallery-filter-foot">
        <button
          type="button"
          className="btn btn-line btn-sm gallery-reset-btn"
          data-testid="filter-reset-btn"
          onClick={onReset}
        >
          重置
        </button>
        <button
          type="button"
          className="btn btn-y btn-sm gallery-apply-btn"
          data-testid="filter-apply-btn"
          disabled={previewCount === undefined}
          onClick={onApply}
        >
          {previewCount !== undefined ? `确认应用 (${previewCount})` : "载入中…"}
        </button>
      </div>
    </div>
  );
}

export function GalleryActiveChips({
  applied,
  defaultFormat,
  onClearFormat,
  onClearCategory,
  onRemoveAttribute,
  onClearAll,
}: {
  applied: GalleryFilterState;
  defaultFormat: Format;
  onClearFormat: () => void;
  onClearCategory: () => void;
  onRemoveAttribute: (code: number) => void;
  onClearAll: () => void;
}) {
  const categoryText =
    applied.category === "pokemon" ? "宝可梦" : applied.category === "trainer" ? "训练家" : "能量";

  return (
    <div className="gallery-active-chips" data-testid="gallery-active-chips">
      {applied.format !== defaultFormat && (
        <button
          type="button"
          className="gallery-chip"
          data-testid="gallery-format-label"
          onClick={onClearFormat}
        >
          <span>{formatLabel(applied.format)}</span>
          <UiIcon name="close" size={12} />
        </button>
      )}
      {applied.category !== "all" && (
        <button type="button" className="gallery-chip" onClick={onClearCategory}>
          <span>{categoryText}</span>
          <UiIcon name="close" size={12} />
        </button>
      )}
      {applied.attributes.map((code) => (
        <button
          key={code}
          type="button"
          className="gallery-chip"
          onClick={() => onRemoveAttribute(code)}
        >
          <EnergyIcon code={code} size={13} />
          <span>{ATTRIBUTE_META[code]?.label}</span>
          <UiIcon name="close" size={12} />
        </button>
      ))}
      <button
        type="button"
        className="gallery-clear-all"
        data-testid="filter-clear-all-btn"
        onClick={onClearAll}
      >
        清除全部
      </button>
    </div>
  );
}

export function GalleryMobileFilterDrawer({
  open,
  dragSensitivity,
  onClose,
  children,
}: {
  open: boolean;
  dragSensitivity: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { className: swipeClassName, ...drawerHandlers } = useDrawerSwipe(onClose, dragSensitivity);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="gallery-drawer-shade" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="筛选卡牌"
        data-testid="gallery-filter-drawer"
        className={`${swipeClassName} gallery-drawer-panel`}
        onClick={(e) => e.stopPropagation()}
        {...drawerHandlers}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
