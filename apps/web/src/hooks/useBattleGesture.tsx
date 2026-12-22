import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useBattleSession } from "../services/battleSession";
import { CardFace } from "@open-poke-dojo/ui";

export type Drag = {
  ref: string;
  print: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  target: number | null;
  ready: boolean;
  blocked: boolean;
};

export const TOUCH_DRAG_DEADZONE = 8;
export const MOUSE_DRAG_DEADZONE = 7;
/** Slope threshold (~16.7 deg) below which a swipe on a scrollable hand pans horizontally. */
export const TOUCH_HORIZONTAL_SCROLL_SLOPE = 0.3;

export function classifyTouchHandGesture({
  dx,
  lift,
  canScrollLeft,
  canScrollRight,
  isCardSelected,
}: {
  dx: number;
  lift: number;
  canScrollLeft: boolean;
  canScrollRight: boolean;
  isCardSelected: boolean;
}): "drag" | "scroll" | "wait" {
  const canScrollInDirection = (dx > 0 && canScrollLeft) || (dx < 0 && canScrollRight);
  if (isCardSelected || !canScrollInDirection) {
    // Wait on a strictly downward pull so a thumb arc that dips briefly can still enter drag.
    if (lift < -8 && Math.abs(dx) < -lift * 0.85) return "wait";
    return "drag";
  }
  if (lift >= 14 || (lift > 0 && lift >= Math.abs(dx) * TOUCH_HORIZONTAL_SCROLL_SLOPE)) {
    return "drag";
  }
  if (Math.abs(dx) >= Math.abs(lift) || lift >= -Math.abs(dx) * 0.6) {
    return "scroll";
  }
  return "wait";
}

export function shouldPromoteHandScrollToDrag({
  dx,
  lift,
  scrolledPx,
  clientY,
  cardTop,
}: {
  dx: number;
  lift: number;
  scrolledPx: number;
  clientY: number;
  cardTop: number;
}): boolean {
  if (scrolledPx >= 42 || Math.abs(dx) >= 64) return false;
  return (lift >= 20 && lift >= Math.abs(dx) * 0.55) || (lift >= 14 && clientY < cardTop - 4);
}

export function isDragDropReady({
  isTouch,
  dx,
  lift,
  cardHeight,
  sensitivity,
  elapsedMs,
  onBoard,
  droppedOnBoard,
  blocked,
}: {
  isTouch: boolean;
  dx: number;
  lift: number;
  cardHeight: number;
  sensitivity: number;
  elapsedMs: number;
  onBoard: boolean;
  droppedOnBoard: boolean;
  blocked: boolean;
}): boolean {
  if (!onBoard || blocked) return false;
  if (!isTouch) return droppedOnBoard;
  const safeSensitivity = Math.max(0.25, sensitivity);
  const dist = Math.hypot(dx, lift);
  const verticalSwipe =
    lift >= Math.max(46, cardHeight * 0.62) / safeSensitivity ||
    (lift >= 22 && Math.max(lift, dist * 0.7) / Math.max(1, elapsedMs) > 0.42);
  const diagonalPull =
    lift >= 22 / safeSensitivity && dist >= Math.max(54, cardHeight * 0.72) / safeSensitivity;
  const boardDrop = droppedOnBoard && lift >= Math.max(20, cardHeight * 0.25) / safeSensitivity;
  return verticalSwipe || diagonalPull || boardDrop;
}

function safeSetPointerCapture(el: HTMLElement | null, pointerId: number) {
  if (!el) return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Synthetic or already-ended pointers can reject capture.
  }
}

function safeReleasePointerCapture(el: HTMLElement | null, pointerId: number) {
  if (!el) return;
  try {
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  } catch {
    // Ignore stale capture release.
  }
}

export function useBattleGesture(
  isTouch: boolean,
  version: number,
  seat: string,
  sensitivity: number,
  playable: Set<string>,
  onInspectFieldEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined,
  isPortraitBoard = isTouch,
) {
  const { catalog, setZoomCard } = useBattleSession();
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const buildDragAtRef = useRef<((clientX: number, clientY: number) => Drag) | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const momentumRaf = useRef<number | null>(null);
  const suppress = useRef(0);
  const inspectFieldEntityRef = useRef(onInspectFieldEntity);
  inspectFieldEntityRef.current = onInspectFieldEntity;

  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };

  const stopMomentum = () => {
    if (momentumRaf.current !== null) {
      cancelAnimationFrame(momentumRaf.current);
      momentumRaf.current = null;
    }
  };

  // Touch browsers can send the compatibility click to the newly mounted zoom backdrop.
  useEffect(() => {
    const reset = () => {
      suppress.current = 0;
    };
    const guard = (event: MouseEvent) => {
      if (event.detail && performance.now() < suppress.current) {
        event.preventDefault();
        event.stopPropagation();
        reset();
      }
    };
    window.addEventListener("pointerdown", reset, true);
    window.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("pointerdown", reset, true);
      window.removeEventListener("click", guard, true);
    };
  }, []);

  useEffect(() => {
    stopMomentum();
    setDrag(null);
    return () => {
      stopMomentum();
      cleanup.current?.();
    };
  }, [version, seat, isTouch, isPortraitBoard]);

  const cancel = () => {
    stopMomentum();
    cleanup.current?.();
    buildDragAtRef.current = null;
    setDrag(null);
  };

  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    stopMomentum();
    const face = (event.target as Element).closest<HTMLElement>("[data-card-print-id]");
    const print = Number(face?.dataset.cardPrintId);
    const card = catalog[print];
    if (!face || !card) return;
    const slot = face.closest<HTMLElement>("[data-hand-ref]");
    const ref = slot?.dataset.handRef;
    const board = face.closest(".mat");
    const scrollEl = slot?.closest<HTMLElement>(".hand-scroll") ?? null;
    const isCardSelected = slot?.dataset.selected === "true";
    const fieldSlotEl = face.closest<HTMLElement>("[data-board-owner][data-board-slot]");
    const rawOwner = fieldSlotEl?.dataset.boardOwner;
    const fieldOwner: "self" | "opp" | null =
      rawOwner === "self" || rawOwner === "opp" ? rawOwner : null;
    const rawFieldSlot = fieldSlotEl?.dataset.boardSlot;
    const fieldSlot =
      rawFieldSlot !== undefined && rawFieldSlot !== "" ? Number(rawFieldSlot) : Number.NaN;
    const isToolPeek = Boolean(face.closest(".tool-peek"));
    const { pointerId, clientX: x, clientY: y } = event;
    let rect = face.getBoundingClientRect();
    const began = performance.now();
    const startScrollLeft = scrollEl ? scrollEl.scrollLeft : 0;
    const maxScrollLeft = scrollEl ? Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth) : 0;
    const effScale =
      scrollEl && scrollEl.offsetWidth > 0
        ? Math.max(0.2, scrollEl.getBoundingClientRect().width / scrollEl.offsetWidth)
        : 1;

    let phase: "pending" | "drag" | "scroll" = "pending";
    let movedPastDeadzone = false;
    let held = false;
    let lastX = x;
    let lastTime = began;
    let scrollVelocity = 0;

    cleanup.current?.();
    const hold = isTouch
      ? window.setTimeout(() => {
          suppress.current = Infinity;
          const inspect = inspectFieldEntityRef.current;
          if (fieldOwner && Number.isSafeInteger(fieldSlot) && inspect) {
            inspect(fieldOwner, fieldSlot, print, isToolPeek);
          } else {
            setZoomCard(card);
          }
          held = true;
        }, 430)
      : undefined;

    const buildDragState = (clientX: number, clientY: number): Drag => {
      const dx = clientX - x;
      const lift = y - clientY;
      const under = document.elementFromPoint(clientX, clientY);
      const hit = under?.closest<HTMLElement>("[data-field-slot]");
      const target = hit ? Number(hit.dataset.fieldSlot) : null;
      const blocked = !playable.has(ref!);
      const onBoard = Boolean(under && board?.contains(under));
      const droppedOnBoard = onBoard && !under?.closest(".table-hand, .hand-bar");
      const ready = isDragDropReady({
        isTouch,
        dx,
        lift,
        cardHeight: rect.height,
        sensitivity,
        elapsedMs: performance.now() - began,
        onBoard,
        droppedOnBoard,
        blocked,
      });
      return {
        ref: ref!,
        print,
        x: clientX,
        y: clientY,
        sx: rect.left + rect.width / 2,
        sy: rect.top + rect.height / 2,
        target,
        ready,
        blocked,
      };
    };

    const enterDrag = (clientX: number, clientY: number) => {
      phase = "drag";
      rect = face.getBoundingClientRect();
      buildDragAtRef.current = buildDragState;
      safeSetPointerCapture(slot, pointerId);
      setDrag(buildDragState(clientX, clientY));
    };

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId || held) return;
      const dx = e.clientX - x;
      const lift = y - e.clientY;
      const deadzone = isTouch ? TOUCH_DRAG_DEADZONE : MOUSE_DRAG_DEADZONE;
      if (phase === "pending" && Math.hypot(dx, lift) < deadzone) return;
      clearTimeout(hold);
      movedPastDeadzone = true;
      if (!slot || !ref || !board) return;

      if (phase === "pending") {
        if (!isTouch) {
          enterDrag(e.clientX, e.clientY);
          return;
        }
        const canScrollLeft = maxScrollLeft > 4 && startScrollLeft > 1;
        const canScrollRight = maxScrollLeft > 4 && startScrollLeft < maxScrollLeft - 1;
        const decision = classifyTouchHandGesture({
          dx,
          lift,
          canScrollLeft,
          canScrollRight,
          isCardSelected,
        });
        if (decision === "wait") return;
        if (decision === "drag") {
          enterDrag(e.clientX, e.clientY);
          return;
        }
        phase = "scroll";
        safeSetPointerCapture(slot, pointerId);
      }

      if (phase === "scroll" && scrollEl) {
        const now = performance.now();
        const dt = Math.max(8, now - lastTime);
        const instantVel = (e.clientX - lastX) / effScale / dt;
        scrollVelocity = scrollVelocity * 0.5 + instantVel * 0.5;
        lastX = e.clientX;
        lastTime = now;

        const targetScroll = Math.max(0, Math.min(maxScrollLeft, startScrollLeft - dx / effScale));
        scrollEl.scrollLeft = targetScroll;

        const scrolledPx = Math.abs(scrollEl.scrollLeft - startScrollLeft) * effScale;
        if (
          shouldPromoteHandScrollToDrag({
            dx,
            lift,
            scrolledPx,
            clientY: e.clientY,
            cardTop: rect.top,
          })
        ) {
          enterDrag(e.clientX, e.clientY);
        }
        return;
      }

      if (phase === "drag") {
        setDrag(buildDragState(e.clientX, e.clientY));
      }
    };

    const startScrollMomentum = () => {
      if (!scrollEl || Math.abs(scrollVelocity) <= 0.12) return;
      let vel = scrollVelocity;
      let prevTs = performance.now();
      const step = (ts: number) => {
        const dt = Math.min(32, Math.max(4, ts - prevTs));
        prevTs = ts;
        const nextLeft = Math.max(0, Math.min(maxScrollLeft, scrollEl.scrollLeft - vel * dt));
        const hitEdge = nextLeft === scrollEl.scrollLeft;
        scrollEl.scrollLeft = nextLeft;
        vel *= Math.pow(0.92, dt / 16);
        if (hitEdge || Math.abs(vel) < 0.05) {
          momentumRaf.current = null;
          return;
        }
        momentumRaf.current = requestAnimationFrame(step);
      };
      momentumRaf.current = requestAnimationFrame(step);
    };

    const stop = (allowMomentum = false) => {
      clearTimeout(hold);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", abort);
      window.removeEventListener("blur", abort);
      if (phase !== "pending" || movedPastDeadzone || held) {
        suppress.current = performance.now() + 260;
      }
      safeReleasePointerCapture(slot, pointerId);
      if (allowMomentum && phase === "scroll") {
        startScrollMomentum();
      }
      buildDragAtRef.current = null;
      cleanup.current = null;
    };

    const up = (e: PointerEvent) => {
      if (e.pointerId === pointerId) stop(true);
    };
    const abort = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerId !== pointerId) return;
      stop(false);
      setDrag(null);
    };

    cleanup.current = () => stop(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", abort);
    window.addEventListener("blur", abort);
  };

  return {
    drag,
    resolveDrop: (clientX: number, clientY: number) => {
      if (!dragRef.current) return null;
      return buildDragAtRef.current ? buildDragAtRef.current(clientX, clientY) : dragRef.current;
    },
    cancel,
    start,
    hasPointer: () => !!cleanup.current,
  };
}

export function DragPreview({
  drag,
  locked,
  needsTarget,
  aim,
}: {
  aim: boolean;
  drag: Drag;
  locked: boolean;
  needsTarget: boolean;
}) {
  const { catalog } = useBattleSession();
  const { sx, sy, x, y, blocked } = drag;
  const ready = locked || (drag.ready && !needsTarget);
  const color = blocked ? "#ff767a" : ready ? "#33efb1" : "#fff";
  return (
    <div className="gesture-overlay" data-testid="drag-preview">
      {aim && !blocked && (
        <svg width="100%" height="100%">
          <path
            d={`M${sx},${sy} Q${(sx + x) / 2},${Math.min(sy, y) - 65} ${x},${y}`}
            stroke={color}
            strokeDasharray="8 5"
            strokeWidth="3"
            fill="none"
          />
          <circle cx={x} cy={y} r="8" stroke={color} strokeWidth="3" fill="none" />
        </svg>
      )}
      <div
        className="gesture-card"
        style={{
          left: x,
          top: y,
          color,
          transform: `translate(-50%,-85%) rotate(${Math.max(-10, Math.min(10, (x - sx) / 20))}deg)`,
        }}
      >
        <b>
          {blocked
            ? "当前无法打出"
            : locked
              ? "松开确认目标"
              : needsTarget
                ? "拖向高亮目标"
                : ready
                  ? "松开打出"
                  : "上滑打出"}
        </b>
        <CardFace card={catalog[drag.print]!} width={86} density="compact" dimmed={blocked} />
      </div>
    </div>
  );
}
