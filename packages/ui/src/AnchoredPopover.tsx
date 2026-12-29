import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type AriaRole,
  type CSSProperties,
  type KeyboardEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

export interface PopoverRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface PopoverSize {
  width: number;
  height: number;
}

export interface PopoverViewport {
  width: number;
  height: number;
  safeTop?: number | undefined;
  safeRight?: number | undefined;
  safeBottom?: number | undefined;
  safeLeft?: number | undefined;
}

export interface PopoverPositionOptions {
  align?: "start" | "end" | undefined;
  preferredSide?: "bottom" | "top" | undefined;
  offset?: number | undefined;
  viewportPadding?: number | undefined;
  matchAnchorWidth?: boolean | undefined;
  minWidth?: number | undefined;
}

export interface ComputedPopoverPosition {
  top: number;
  left: number;
  width?: number | undefined;
  maxWidth: number;
  maxHeight: number;
  placement: "bottom" | "top";
}

function resolvePlacement(
  preferredSide: "bottom" | "top",
  popoverHeight: number,
  spaceBelow: number,
  spaceAbove: number,
): "bottom" | "top" {
  const threshold = popoverHeight > 0 ? popoverHeight : 120;
  if (preferredSide === "bottom" && threshold > spaceBelow && spaceAbove > spaceBelow) return "top";
  if (preferredSide === "top" && threshold > spaceAbove && spaceBelow > spaceAbove) return "bottom";
  return preferredSide;
}

/**
 * Pure viewport-clamped positioning calculation for anchored popovers.
 * Flips vertically when the preferred side lacks room and clamps horizontally
 * and vertically within the viewport + safe-area insets.
 */
export function computePopoverPosition(
  anchor: PopoverRect,
  popover: PopoverSize,
  viewport: PopoverViewport,
  options: PopoverPositionOptions = {},
): ComputedPopoverPosition {
  const align = options.align ?? "start";
  const preferredSide = options.preferredSide ?? "bottom";
  const offset = options.offset ?? 6;
  const padding = options.viewportPadding ?? 8;
  const matchAnchorWidth = options.matchAnchorWidth ?? true;
  const minWidth = Math.max(0, options.minWidth ?? 0);

  const minLeft = padding + Math.max(0, viewport.safeLeft ?? 0);
  const maxRight = Math.max(
    minLeft,
    viewport.width - padding - Math.max(0, viewport.safeRight ?? 0),
  );
  const minTop = padding + Math.max(0, viewport.safeTop ?? 0);
  const maxBottom = Math.max(
    minTop,
    viewport.height - padding - Math.max(0, viewport.safeBottom ?? 0),
  );

  const availableWidth = Math.max(0, maxRight - minLeft);
  const availableHeight = Math.max(0, maxBottom - minTop);
  const baseWidth = matchAnchorWidth
    ? Math.max(0, anchor.width)
    : popover.width > 0
      ? popover.width
      : availableWidth;
  const targetWidth = Math.min(Math.max(baseWidth, minWidth), availableWidth);

  const rawLeft = align === "end" ? anchor.right - targetWidth : anchor.left;
  const left = Math.max(minLeft, Math.min(rawLeft, maxRight - targetWidth));

  const spaceBelow = Math.max(0, maxBottom - (anchor.bottom + offset));
  const spaceAbove = Math.max(0, anchor.top - offset - minTop);
  const placement = resolvePlacement(preferredSide, popover.height, spaceBelow, spaceAbove);

  const sideSpace = placement === "bottom" ? spaceBelow : spaceAbove;
  const maxHeight = Math.min(availableHeight, Math.max(sideSpace, Math.min(80, availableHeight)));
  const effectiveHeight = Math.min(popover.height, maxHeight);
  const rawTop =
    placement === "bottom" ? anchor.bottom + offset : anchor.top - offset - effectiveHeight;
  const top = Math.max(minTop, Math.min(rawTop, maxBottom - effectiveHeight));

  return {
    top: Math.round(top * 100) / 100,
    left: Math.round(left * 100) / 100,
    ...(matchAnchorWidth ? { width: Math.round(targetWidth * 100) / 100 } : {}),
    maxWidth: Math.round(availableWidth * 100) / 100,
    maxHeight: Math.round(maxHeight * 100) / 100,
    placement,
  };
}

function samePosition(a: ComputedPopoverPosition | null, b: ComputedPopoverPosition): boolean {
  return (
    a !== null &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.maxWidth === b.maxWidth &&
    a.maxHeight === b.maxHeight &&
    a.placement === b.placement
  );
}

interface PopoverTreeContextValue {
  registerChildContains: (
    id: string,
    checker: (target: Node | null, path: EventTarget[]) => boolean,
  ) => () => void;
}

const PopoverTreeContext = createContext<PopoverTreeContextValue | null>(null);
const openPopoverStack: string[] = [];

function readSafeAreaInsets() {
  if (typeof document === "undefined" || !document.body) {
    return { safeTop: 0, safeRight: 0, safeBottom: 0, safeLeft: 0 };
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:0;height:0;" +
    "padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) " +
    "env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);";
  document.body.appendChild(probe);
  const style = window.getComputedStyle(probe);
  const px = (v: string) => Number.parseFloat(v) || 0;
  const insets = {
    safeTop: px(style.paddingTop),
    safeRight: px(style.paddingRight),
    safeBottom: px(style.paddingBottom),
    safeLeft: px(style.paddingLeft),
  };
  probe.remove();
  return insets;
}

function readViewport(): PopoverViewport {
  const vv = window.visualViewport;
  return {
    width: vv ? Math.min(window.innerWidth, vv.width) : window.innerWidth,
    height: vv ? Math.min(window.innerHeight, vv.offsetTop + vv.height) : window.innerHeight,
    ...readSafeAreaInsets(),
  };
}

function combineMaxHeight(
  callerMaxHeight: CSSProperties["maxHeight"],
  computedMaxHeight: number,
): string {
  const bound = `${computedMaxHeight}px`;
  if (callerMaxHeight === undefined) return bound;
  const callerCss = typeof callerMaxHeight === "number" ? `${callerMaxHeight}px` : callerMaxHeight;
  return `min(${callerCss}, ${bound})`;
}

export interface AnchoredPopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  id?: string | undefined;
  ariaLabel?: string | undefined;
  role?: AriaRole | undefined;
  align?: "start" | "end" | undefined;
  preferredSide?: "bottom" | "top" | undefined;
  offset?: number | undefined;
  viewportPadding?: number | undefined;
  matchAnchorWidth?: boolean | undefined;
  minWidth?: number | undefined;
  zIndex?: string | number | undefined;
  backdrop?: boolean | undefined;
  restoreFocusOnEscape?: boolean | undefined;
  closeOnFocusOutside?: boolean | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
  "data-testid"?: string | undefined;
  onKeyDown?: KeyboardEventHandler<HTMLElement> | undefined;
  children: ReactNode;
}

export function AnchoredPopover({
  open,
  anchorRef,
  onClose,
  id,
  ariaLabel,
  role,
  align = "start",
  preferredSide = "bottom",
  offset = 6,
  viewportPadding = 8,
  matchAnchorWidth = true,
  minWidth,
  zIndex = "var(--z-dropdown)",
  backdrop = false,
  restoreFocusOnEscape = true,
  closeOnFocusOutside = true,
  className,
  style,
  "data-testid": testId,
  onKeyDown,
  children,
}: AnchoredPopoverProps) {
  const instanceId = useId();
  const parentTree = useContext(PopoverTreeContext);
  const panelRef = useRef<HTMLElement | null>(null);
  const childCheckersRef = useRef<
    Map<string, (target: Node | null, path: EventTarget[]) => boolean>
  >(new Map());
  const handledNativeClicksRef = useRef<WeakSet<Event>>(new WeakSet());
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [position, setPosition] = useState<ComputedPopoverPosition | null>(null);

  const containsEventTarget = useCallback(
    (target: Node | null, path: EventTarget[]): boolean => {
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      if (anchor && (path.includes(anchor) || (target !== null && anchor.contains(target)))) {
        return true;
      }
      if (panel && (path.includes(panel) || (target !== null && panel.contains(target)))) {
        return true;
      }
      for (const check of childCheckersRef.current.values()) {
        if (check(target, path)) return true;
      }
      return false;
    },
    [anchorRef],
  );

  const treeContextValue = useMemo<PopoverTreeContextValue>(
    () => ({
      registerChildContains(childId, checker) {
        childCheckersRef.current.set(childId, checker);
        return () => {
          childCheckersRef.current.delete(childId);
        };
      },
    }),
    [],
  );

  // Track open stack (for topmost Escape dismissal) & parent-child nesting (for outside click).
  useEffect(() => {
    if (!open) return;
    openPopoverStack.push(instanceId);
    const unregisterChild = parentTree?.registerChildContains(instanceId, containsEventTarget);
    return () => {
      const idx = openPopoverStack.lastIndexOf(instanceId);
      if (idx >= 0) openPopoverStack.splice(idx, 1);
      unregisterChild?.();
    };
  }, [open, instanceId, parentTree, containsEventTarget]);

  const applyPositionToDom = useCallback(
    (panel: HTMLElement, next: ComputedPopoverPosition) => {
      panel.style.top = `${next.top}px`;
      panel.style.left = `${next.left}px`;
      if (next.width !== undefined) {
        panel.style.width = `${next.width}px`;
      }
      panel.style.maxWidth = `${next.maxWidth}px`;
      panel.style.maxHeight = combineMaxHeight(style?.maxHeight, next.maxHeight);
      panel.dataset.placement = next.placement;
    },
    [style?.maxHeight],
  );

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const next = computePopoverPosition(
      anchor.getBoundingClientRect(),
      panel.getBoundingClientRect(),
      readViewport(),
      { align, preferredSide, offset, viewportPadding, matchAnchorWidth, minWidth },
    );
    applyPositionToDom(panel, next);
    setPosition((prev) => (samePosition(prev, next) ? prev : next));
  }, [
    anchorRef,
    align,
    preferredSide,
    offset,
    viewportPadding,
    matchAnchorWidth,
    minWidth,
    applyPositionToDom,
  ]);

  // Compute initial placement synchronously before paint and track resize/scroll/content changes.
  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();

    const onResize = () => updatePosition();
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && panelRef.current?.contains(target)) return;
      updatePosition();
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    window.visualViewport?.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("scroll", onResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => updatePosition());
      if (panelRef.current) observer.observe(panelRef.current);
      if (anchorRef.current) observer.observe(anchorRef.current);
    }

    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("scroll", onResize);
      observer?.disconnect();
    };
  }, [open, anchorRef, updatePosition]);

  // Outside-click, Escape (topmost only), and Tab focus-outside dismissal.
  useEffect(() => {
    if (!open) return;

    // Close after an outside click activates its target (never on pointerdown/blur,
    // which collapses layout before pointerup and can swallow taps).
    const onOutsideClick = (event: MouseEvent) => {
      if (handledNativeClicksRef.current.has(event)) return;
      const target = event.target as Node | null;
      const path = typeof event.composedPath === "function" ? event.composedPath() : [];
      if (containsEventTarget(target, path)) return;
      onCloseRef.current();
    };

    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (openPopoverStack[openPopoverStack.length - 1] !== instanceId) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onCloseRef.current();
        if (restoreFocusOnEscape) {
          anchorRef.current?.focus({ preventScroll: true });
        }
        return;
      }
      if (closeOnFocusOutside && event.key === "Tab") {
        requestAnimationFrame(() => {
          const active = document.activeElement;
          if (active && !containsEventTarget(active, [])) {
            onCloseRef.current();
          }
        });
      }
    };

    document.addEventListener("click", onOutsideClick);
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => {
      document.removeEventListener("click", onOutsideClick);
      document.removeEventListener("keydown", onDocumentKeyDown);
    };
  }, [open, instanceId, anchorRef, containsEventTarget, restoreFocusOnEscape, closeOnFocusOutside]);

  if (!open || typeof document === "undefined") return null;

  const mergedStyle: CSSProperties = {
    ...style,
    position: "fixed",
    zIndex,
    top: position ? `${position.top}px` : 0,
    left: position ? `${position.left}px` : 0,
    ...(position?.width !== undefined ? { width: `${position.width}px` } : {}),
    maxWidth: position ? `${position.maxWidth}px` : `calc(100vw - ${viewportPadding * 2}px)`,
    maxHeight: position ? combineMaxHeight(style?.maxHeight, position.maxHeight) : style?.maxHeight,
  };

  return createPortal(
    <PopoverTreeContext.Provider value={treeContextValue}>
      {backdrop && (
        <div
          className="opd-popover-backdrop"
          style={{ zIndex }}
          aria-hidden="true"
          onClick={() => onCloseRef.current()}
        />
      )}
      <section
        ref={panelRef}
        id={id}
        role={role}
        aria-label={ariaLabel}
        data-testid={testId}
        data-placement={position?.placement ?? preferredSide}
        className={className ? `opd-popover ${className}` : "opd-popover"}
        style={mergedStyle}
        onClickCapture={(event) => {
          handledNativeClicksRef.current.add(event.nativeEvent);
        }}
        onKeyDown={onKeyDown}
      >
        {children}
      </section>
    </PopoverTreeContext.Provider>,
    document.body,
  );
}
