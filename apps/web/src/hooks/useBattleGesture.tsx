import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useBattleSession } from "../services/battleSession";
import { CardFace } from "@open-poke-dojo/ui";

type Drag = {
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
  const [drag, setDrag] = useState<Drag | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const suppress = useRef(0);
  const inspectFieldEntityRef = useRef(onInspectFieldEntity);
  inspectFieldEntityRef.current = onInspectFieldEntity;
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
    setDrag(null);
    return () => cleanup.current?.();
  }, [version, seat, isTouch, isPortraitBoard]);
  const cancel = () => {
    cleanup.current?.();
    setDrag(null);
  };
  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    const face = (event.target as Element).closest<HTMLElement>("[data-card-print-id]");
    const print = Number(face?.dataset.cardPrintId);
    const card = catalog[print];
    if (!face || !card) return;
    const slot = face.closest<HTMLElement>("[data-hand-ref]");
    const ref = slot?.dataset.handRef;
    const board = face.closest(".mat");
    const fieldSlotEl = face.closest<HTMLElement>("[data-board-owner][data-board-slot]");
    const rawOwner = fieldSlotEl?.dataset.boardOwner;
    const fieldOwner: "self" | "opp" | null =
      rawOwner === "self" || rawOwner === "opp" ? rawOwner : null;
    const rawFieldSlot = fieldSlotEl?.dataset.boardSlot;
    const fieldSlot =
      rawFieldSlot !== undefined && rawFieldSlot !== "" ? Number(rawFieldSlot) : Number.NaN;
    const isToolPeek = Boolean(face.closest(".tool-peek"));
    const { pointerId, clientX: x, clientY: y } = event;
    const rect = face.getBoundingClientRect();
    const began = performance.now();
    let moving = false;
    cleanup.current?.();
    let held = false;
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
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId || held) return;
      const dx = e.clientX - x,
        lift = y - e.clientY;
      if (!moving && Math.hypot(dx, lift) < (isTouch ? 9 : 7)) return;
      clearTimeout(hold);
      if (!slot || !ref || !board) return;
      if (!moving && isTouch && (lift < 0 || Math.abs(dx) > lift)) {
        suppress.current = performance.now() + 260;
        stop();
        return;
      }
      if (!moving) {
        slot.setPointerCapture(pointerId);
        moving = true;
      }
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const hit = under?.closest<HTMLElement>("[data-field-slot]");
      const target = hit ? Number(hit.dataset.fieldSlot) : null;
      const blocked = !playable.has(ref);
      const swipe =
        lift >= Math.max(46, rect.height * 0.62) / sensitivity ||
        (lift >= 26 && lift / Math.max(1, performance.now() - began) > 0.42);
      const droppedOnOwnField = !!under && !!under.closest(".own") && !under.closest(".table-hand");
      const ready =
        !!under &&
        board.contains(under) &&
        !blocked &&
        (isTouch ? swipe || (!isPortraitBoard && droppedOnOwnField) : droppedOnOwnField);
      setDrag({
        ref,
        print,
        x: e.clientX,
        y: e.clientY,
        sx: rect.left + rect.width / 2,
        sy: rect.top + rect.height / 2,
        target,
        ready,
        blocked,
      });
    };
    const stop = () => {
      clearTimeout(hold);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", abort);
      window.removeEventListener("blur", abort);
      if (moving || held) suppress.current = performance.now() + 260;
      if (slot?.hasPointerCapture(pointerId)) slot.releasePointerCapture(pointerId);
      cleanup.current = null;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === pointerId) stop();
    };
    const abort = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerId !== pointerId) return;
      stop();
      setDrag(null);
    };
    cleanup.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", abort);
    window.addEventListener("blur", abort);
  };
  return {
    drag,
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
