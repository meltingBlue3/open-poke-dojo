import { useEffect, useState } from "react";

function buildMobileMediaQuery(breakpoint: number): string {
  return `(max-width: ${breakpoint - 1}px), (max-height: 500px) and (pointer: coarse)`;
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
