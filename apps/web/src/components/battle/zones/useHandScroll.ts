import { bindHorizontalWheel } from "@open-poke-dojo/ui";
import { useCallback, useEffect, useRef, useState } from "react";

export function useHandScroll(handCount: number, handW: number, handStep: number) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const syncScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 4;
    const right = maxScroll > 4 && el.scrollLeft < maxScroll - 4;
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    syncScrollEdges();
    const el = scrollRef.current;
    if (!el) return;
    // Include the arrow buttons so scrolling continues when one appears under the pointer.
    const unbindWheel = bindHorizontalWheel(el, el.parentElement ?? el);
    el.addEventListener("scroll", syncScrollEdges, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncScrollEdges) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    window.addEventListener("resize", syncScrollEdges);
    return () => {
      unbindWheel?.();
      el.removeEventListener("scroll", syncScrollEdges);
      ro?.disconnect();
      window.removeEventListener("resize", syncScrollEdges);
    };
  }, [syncScrollEdges, handCount, handW, handStep]);

  const scrollHandBy = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(180, handW * 2), behavior: "smooth" });
  };
  return { scrollEdges, scrollRef, scrollHandBy };
}
