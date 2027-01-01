import styles from "./CardSearchPromptModal.module.css";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { computePickedPlaceholderCount } from "./cardSearchHelpers";
import type { CardSearchCandidate } from "./CardSearchPromptModal";

const CATEGORY_TABS = [
  { id: "all", label: "全部" },
  { id: "pokemon", label: "宝可梦" },
  { id: "trainer", label: "训练家" },
  { id: "energy", label: "能量" },
] as const;

export function SearchCardTile({
  cand,
  card,
  picked,
  playable,
  disabledReason,
  className,
  onToggleRef,
  onZoomCard,
}: {
  cand: CardSearchCandidate;
  card: CardPresentation | undefined;
  picked: boolean;
  playable: boolean;
  disabledReason: string | null;
  className?: string | undefined;
  onToggleRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
}) {
  const disabled = Boolean(disabledReason);
  if (!card) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && onToggleRef(cand.searchRef)}
        className={`prompt-fallback-btn ${picked ? "picked" : ""} ${className ?? ""}`.trim()}
      >
        {cand.fallbackLabel}
      </button>
    );
  }
  return (
    <div
      className={`search-card-tile ${disabled ? styles.tileDisabled : ""} ${className ?? ""}`.trim()}
      data-disabled={disabled ? "true" : undefined}
      title={disabledReason ?? undefined}
    >
      <div className={styles.cardFrame}>
        <CardFace
          card={card}
          width="100%"
          density="compact"
          playable={!picked && playable && !disabled}
          selected={picked}
          dimmed={disabled}
          onClick={disabled ? undefined : () => onToggleRef(cand.searchRef)}
        />
        {picked && (
          <span className={styles.removeBadge} aria-hidden="true">
            <UiIcon name="close" size={11} strokeWidth={2.6} />
          </span>
        )}
        {disabledReason && <span className={styles.disabledBadge}>{disabledReason}</span>}
        <button
          type="button"
          className="pzoom"
          aria-label={`放大查看 ${card.name}`}
          data-testid={`search-zoom-${cand.searchRef}`}
          onClick={(e) => {
            e.stopPropagation();
            onZoomCard?.(card);
          }}
        >
          <UiIcon name="search" size={13} strokeWidth={2.4} />
        </button>
      </div>
      {cand.caption && <div className="prompt-card-caption">{cand.caption}</div>}
    </div>
  );
}

export function SearchToolbar({
  category,
  sortByName,
  onChangeCategory,
  onToggleSortByName,
}: {
  category: string;
  sortByName: boolean;
  onChangeCategory: (v: string) => void;
  onToggleSortByName: () => void;
}) {
  return (
    <div className={styles.tools} role="group" aria-label="卡牌筛选与排序">
      <div className={styles.filterGroup}>
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={styles.filterChip}
            aria-pressed={category === tab.id}
            onClick={() => onChangeCategory(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={styles.sortBtn}
        data-testid="search-sort-name-btn"
        aria-pressed={sortByName}
        onClick={onToggleSortByName}
      >
        <UiIcon name="swap" size={12} />
        <span>按名称排序</span>
      </button>
    </div>
  );
}

export function PickedCardSection({
  pickedList,
  maxAllowed,
  hasCaptions,
  isMobile,
  catalog,
  onToggleRef,
  onZoomCard,
}: {
  pickedList: CardSearchCandidate[];
  maxAllowed: number;
  hasCaptions: boolean;
  isMobile: boolean;
  catalog: BattleCatalog;
  onToggleRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
}) {
  const placeholderCount = computePickedPlaceholderCount(pickedList.length, maxAllowed);
  return (
    <div className={styles.pickedSection} data-testid="search-picked-zone">
      <div className="prompt-section-label blue" data-testid="search-picked-count">
        已选卡牌 ({pickedList.length}/{maxAllowed})
      </div>
      <div className={`prompt-card-grid ${isMobile ? "mobile" : ""}`.trim()}>
        {pickedList.map((cand) => (
          <SearchCardTile
            key={cand.searchRef}
            cand={cand}
            card={cand.print !== null ? catalog[cand.print] : undefined}
            picked
            playable={false}
            disabledReason={null}
            onToggleRef={onToggleRef}
            onZoomCard={onZoomCard}
          />
        ))}
        {Array.from({ length: placeholderCount }, (_, idx) => (
          <div
            key={`slot-${idx}`}
            className={styles.placeholderSlot}
            data-testid="search-picked-placeholder"
            aria-hidden="true"
          >
            <div className={styles.placeholderCard}>
              <UiIcon name="plus" size={16} strokeWidth={2.2} />
              <span>待选</span>
            </div>
            {hasCaptions && <div className={styles.captionSpacer} />}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SelectableEmptyState({
  hasAnyLegal,
  hasReadonly,
  hasFilter,
  pickedCount,
  onResetFilters,
}: {
  hasAnyLegal: boolean;
  hasReadonly: boolean;
  hasFilter: boolean;
  pickedCount: number;
  onResetFilters: () => void;
}) {
  if (!hasAnyLegal) {
    return (
      <div className={styles.emptyNotice} data-testid="search-empty-notice">
        <span>当前没有符合条件的卡牌{hasReadonly ? "，可浏览下方其他卡牌核对牌库" : ""}</span>
      </div>
    );
  }
  if (hasFilter) {
    return (
      <div className={styles.emptyNotice} data-testid="search-filter-empty">
        <span>没有匹配当前筛选的可选卡牌</span>
        <button
          type="button"
          className={styles.resetFilterBtn}
          data-testid="search-reset-filters-btn"
          onClick={onResetFilters}
        >
          清除筛选
        </button>
      </div>
    );
  }
  if (pickedCount > 0) {
    return (
      <div className={styles.emptyNotice}>
        <span>可选卡牌已全部加入上方已选区</span>
      </div>
    );
  }
  return null;
}
