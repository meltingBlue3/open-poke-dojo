import { useRef, type PointerEvent } from "react";

export function useDrawerSwipe(close: () => void, sensitivity: number) {
  const swipe = useRef<{
    id: number;
    x: number;
    y: number;
    last: number;
    time: number;
    velocity: number;
    active: boolean;
  } | null>(null);
  const block = useRef(false);
  function finish(e: PointerEvent<HTMLDivElement>, commit: boolean) {
    const g = swipe.current;
    if (!g || g.id !== e.pointerId) return;
    swipe.current = null;
    if (!g.active) return;
    const node = e.currentTarget;
    node.style.removeProperty("transform");
    node.style.removeProperty("transition");
    node.parentElement?.style.removeProperty("--shade");
    block.current = true;
    if (commit && (e.clientX - g.x > 72 / sensitivity || g.velocity > 0.45)) close();
  }
  return {
    className: "slide-drawer",
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      block.current = false;
      if ((e.target as Element).closest("input,textarea,select,[data-card-print-id],img")) return;
      swipe.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        last: e.clientX,
        time: e.timeStamp,
        velocity: 0,
        active: false,
      };
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const g = swipe.current;
      if (!g || g.id !== e.pointerId) return;
      const dx = Math.max(0, e.clientX - g.x);
      const node = e.currentTarget;
      if (!g.active) {
        if (Math.abs(e.clientY - g.y) > 10 && Math.abs(e.clientY - g.y) > dx) {
          swipe.current = null;
          return;
        }
        if (dx < 10) return;
        node.setPointerCapture(g.id);
        g.active = true;
      }
      g.velocity =
        g.velocity * 0.5 + ((e.clientX - g.last) / Math.max(8, e.timeStamp - g.time)) * 0.5;
      g.time = e.timeStamp;
      g.last = e.clientX;
      node.style.transition = "none";
      node.style.transform = `translateX(${dx}px)`;
      node.parentElement?.style.setProperty(
        "--shade",
        String(0.48 * Math.max(0, 1 - dx / node.offsetWidth)),
      );
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => finish(e, true),
    onPointerCancel: (e: PointerEvent<HTMLDivElement>) => finish(e, false),
    onClickCapture(e: React.MouseEvent) {
      if (block.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        block.current = false;
      }
    },
  };
}
