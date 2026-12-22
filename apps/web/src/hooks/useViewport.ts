import { useEffect, useState } from "react";

function buildMobileMediaQuery(breakpoint: number): string {
  return `(max-width: ${breakpoint - 1}px), (max-height: 500px) and (pointer: coarse)`;
}

export interface BattleViewportMode {
  /** Touch-first interaction mode (long-press zoom, no hover preview, touch allocation UI). */
  isTouchInput: boolean;
  /** Portrait 390x844 mobile board layout vs. landscape 960x800 board layout. */
  isPortraitBoard: boolean;
  /** Landscape touch device (phone landscape / tablet) using the 960x800 board geometry. */
  isLandscapeTouch: boolean;
  /** Compact landscape touch viewport where the desktop right sidebar must stay collapsed. */
  forcePureArena: boolean;
}

export function resolveBattleViewportMode(params: {
  isMobile: boolean;
  viewport: { w: number; h: number };
  isCoarsePointer: boolean;
}): BattleViewportMode {
  const { isMobile, viewport, isCoarsePointer } = params;
  const isTouchInput = isMobile || isCoarsePointer;
  const isLandscapePhoneOrWide = viewport.w > viewport.h && viewport.w >= 640;
  const isPortraitBoard = isMobile && !isLandscapePhoneOrWide;
  const isLandscapeTouch = !isPortraitBoard && isTouchInput;
  const forcePureArena = isLandscapeTouch && (isMobile || viewport.w < 960 || viewport.h <= 560);
  return {
    isTouchInput,
    isPortraitBoard,
    isLandscapeTouch,
    forcePureArena,
  };
}

export function useIsMobile(breakpoint = 768): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    if (typeof window.matchMedia === "function") {
      return window.matchMedia(buildMobileMediaQuery(breakpoint)).matches;
    }
    return window.innerWidth < breakpoint;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(buildMobileMediaQuery(breakpoint));
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [breakpoint]);

  return isMobile;
}

export function useBattleViewportMode(viewport: { w: number; h: number }): BattleViewportMode {
  const isMobile = useIsMobile();
  const [isCoarsePointer, setIsCoarsePointer] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(pointer: coarse)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setIsCoarsePointer(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return resolveBattleViewportMode({ isMobile, viewport, isCoarsePointer });
}
