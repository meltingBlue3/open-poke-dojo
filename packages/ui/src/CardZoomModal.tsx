import { bindHorizontalWheel } from "./horizontalWheel.js";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import { CardFace, type CardPresentation } from "./CardFace.js";
import { UiIcon } from "./UiIcon.js";

export type CardZoomItemGroup = "pokemon" | "base" | "tool" | "energy";

export interface CardZoomItem {
  key: string;
  card: CardPresentation;
  group: CardZoomItemGroup;
  roleLabel: string;
  badge?: string | undefined;
  dimmed?: boolean | undefined;
}

export interface CardZoomCollection {
  title: string;
  subtitle?: string | undefined;
  items: CardZoomItem[];
  initialIndex?: number | undefined;
}

export interface CardZoomModalProps {
  card?: CardPresentation | null | undefined;
  collection?: CardZoomCollection | null | undefined;
  artBaseUrl?: string | undefined;
  onClose: () => void;
  children?: ReactNode;
}

function clampIndex(index: number | undefined, length: number): number {
  if (length <= 0) return 0;
  const raw = index ?? 0;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(length - 1, Math.trunc(raw)));
}

function formatStripRoleLabel(item: CardZoomItem): string {
  switch (item.group) {
    case "pokemon":
      return "当前";
    case "base":
      return item.badge?.trim() || "底座";
    case "tool":
      return item.dimmed ? "道具(封)" : "道具";
    case "energy": {
      const badge = item.badge?.trim();
      if (badge) {
        const unitMatch = badge.match(/(\d+)\s*能/);
        if (unitMatch) {
          return `能量·${unitMatch[1]}能`;
        }
        if (badge.startsWith("×")) {
          const compactMultiplier = badge.replace(/\s*能量$/, "");
          return `能量 ${compactMultiplier}`;
        }
      }
      if (item.roleLabel.includes("充当")) {
        return "充当能量";
      }
      return "能量";
    }
  }
}

export function CardZoomModal({
  card = null,
  collection = null,
  artBaseUrl,
  onClose,
  children,
}: CardZoomModalProps) {
  const isCollectionMode = Boolean(collection && collection.items.length > 0);
  const itemCount = isCollectionMode ? collection!.items.length : 0;

  const [activeIndex, setActiveIndex] = useState(() =>
    clampIndex(collection?.initialIndex, itemCount),
  );
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setActiveIndex(clampIndex(collection?.initialIndex, collection?.items.length ?? 0));
    setTilt({ rx: 0, ry: 0 });
  }, [collection]);

  const safeIndex = isCollectionMode ? clampIndex(activeIndex, itemCount) : 0;
  const activeItem = isCollectionMode ? collection!.items[safeIndex]! : null;
  const displayCard = activeItem ? activeItem.card : card;
  const isOpen = Boolean(displayCard);
  const hasMultiple = isCollectionMode && itemCount > 1;

  const goPrev = useCallback(() => {
    if (!hasMultiple) return;
    setTilt({ rx: 0, ry: 0 });
    setActiveIndex((prev) => (clampIndex(prev, itemCount) - 1 + itemCount) % itemCount);
  }, [hasMultiple, itemCount]);

  const goNext = useCallback(() => {
    if (!hasMultiple) return;
    setTilt({ rx: 0, ry: 0 });
    setActiveIndex((prev) => (clampIndex(prev, itemCount) + 1) % itemCount);
  }, [hasMultiple, itemCount]);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      previouslyFocused?.focus?.();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
      } else if (hasMultiple && event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (hasMultiple && event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, hasMultiple, goPrev, goNext]);

  useEffect(() => {
    if (!hasMultiple) return;
    thumbRefs.current[safeIndex]?.scrollIntoView?.({
      behavior: "smooth",
      inline: "nearest",
      block: "nearest",
    });
  }, [hasMultiple, safeIndex]);

  if (!displayCard) return null;

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 16, ry: px * 18 });
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (!hasMultiple || event.touches.length !== 1) return;
    const touch = event.touches[0]!;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!hasMultiple || !start || event.changedTouches.length === 0) return;
    const touch = event.changedTouches[0]!;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) {
        goNext();
      } else {
        goPrev();
      }
    }
  };

  const dialogLabel =
    isCollectionMode && activeItem
      ? `${collection!.title} 卡片集合预览（当前：${activeItem.card.name}）`
      : `${displayCard.name} 卡面预览`;

  const cardWrapClass = isCollectionMode
    ? hasMultiple
      ? "opd-zoom-card-wrap is-collection-multi"
      : "opd-zoom-card-wrap is-collection-single"
    : "opd-zoom-card-wrap";

  const showActiveCardName = Boolean(
    isCollectionMode && activeItem && activeItem.card.name !== collection!.title,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dialogLabel}
      data-testid="card-zoom-modal"
      className={`opd-zoom-backdrop ${isCollectionMode ? "is-collection" : ""}`.trim()}
      onClick={onClose}
    >
      {isCollectionMode && activeItem && (
        <div className="opd-zoom-header" onClick={(event) => event.stopPropagation()}>
          <div className="opd-zoom-header-top">
            <h2 className="opd-zoom-title">{collection!.title}</h2>
            <span className="opd-zoom-counter">
              {safeIndex + 1} / {itemCount}
            </span>
          </div>
          {collection!.subtitle && <p className="opd-zoom-subtitle">{collection!.subtitle}</p>}
          <div className="opd-zoom-header-meta">
            <div className="opd-zoom-role-row">
              <span
                className={`opd-zoom-role-pill group-${activeItem.group} ${activeItem.dimmed ? "is-dimmed" : ""}`.trim()}
                data-testid="zoom-active-role"
              >
                <span>{activeItem.roleLabel}</span>
                {activeItem.badge && (
                  <span className="opd-zoom-role-badge">{activeItem.badge}</span>
                )}
              </span>
              {showActiveCardName && (
                <span className="opd-zoom-active-name">{activeItem.card.name}</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div
        className={isCollectionMode ? "opd-zoom-stage" : undefined}
        onClick={(event) => event.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {hasMultiple && (
          <button
            type="button"
            className="opd-zoom-nav-btn"
            data-testid="zoom-prev-btn"
            aria-label="上一张卡片"
            onClick={goPrev}
          >
            <UiIcon name="chevron-left" size={20} />
          </button>
        )}

        <div
          className={cardWrapClass}
          onPointerMove={handleMove}
          onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
        >
          <div
            style={{
              transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transition:
                tilt.rx === 0 && tilt.ry === 0 ? "transform 0.35s ease" : "transform 0.08s linear",
              transformStyle: "preserve-3d",
              borderRadius: 14,
              boxShadow: "0 28px 60px rgba(8, 16, 36, 0.55)",
            }}
          >
            <CardFace
              card={displayCard}
              artBaseUrl={artBaseUrl}
              density="full"
              width="100%"
              dimmed={Boolean(activeItem?.dimmed)}
            />
          </div>
        </div>

        {hasMultiple && (
          <button
            type="button"
            className="opd-zoom-nav-btn"
            data-testid="zoom-next-btn"
            aria-label="下一张卡片"
            onClick={goNext}
          >
            <UiIcon name="chevron-right" size={20} />
          </button>
        )}
      </div>

      {hasMultiple && (
        <div
          ref={bindHorizontalWheel}
          className="opd-zoom-strip"
          data-testid="zoom-collection-strip"
          onClick={(event) => event.stopPropagation()}
        >
          {collection!.items.map((item, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={item.key}
                ref={(el) => {
                  thumbRefs.current[idx] = el;
                }}
                type="button"
                className={`opd-zoom-thumb ${isSelected ? "is-active" : ""}`.trim()}
                data-testid={`zoom-collection-item-${idx}`}
                aria-pressed={isSelected}
                aria-label={`${item.roleLabel} · ${item.card.name}`}
                onClick={() => {
                  setTilt({ rx: 0, ry: 0 });
                  setActiveIndex(idx);
                }}
              >
                <CardFace
                  card={item.card}
                  artBaseUrl={artBaseUrl}
                  density="micro"
                  width={54}
                  dimmed={Boolean(item.dimmed)}
                />
                <span className="opd-zoom-thumb-label">{formatStripRoleLabel(item)}</span>
              </button>
            );
          })}
        </div>
      )}

      {children && <div onClick={(e) => e.stopPropagation()}>{children}</div>}

      <button
        ref={closeBtnRef}
        type="button"
        className="opd-zoom-close-btn"
        onClick={onClose}
        aria-label="关闭卡图预览"
      >
        <UiIcon name="close" size={20} />
      </button>
    </div>
  );
}
