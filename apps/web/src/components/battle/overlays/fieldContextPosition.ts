import type { OverlayAnchors } from "./overlayAnchor";
export function fieldContextPosition(coords: OverlayAnchors, slot: number, isMobile: boolean) {
  const anchor = coords.context;
  const popW = isMobile ? 250 : 262;
  let popLeft = isMobile ? 70 : 520;
  let popTop = isMobile ? 430 : 390;

  if (anchor) {
    if (isMobile) {
      popLeft = Math.max(8, Math.min(anchor.matW - popW - 8, anchor.cx - popW / 2));
      popTop = slot === 0 ? Math.max(56, anchor.top - 10) : Math.max(56, anchor.top - 180);
      if (slot === 0) {
        // Place above Active card on mobile so Active & Bench remain clear
        popTop = Math.max(56, Math.min(anchor.matH - 280, anchor.top - 170));
      }
    } else {
      // Place neatly to the right of the clicked Pokémon (or left if near right edge)
      const rightCandidate = anchor.right + 12;
      const leftCandidate = anchor.left - popW - 12;
      popLeft =
        rightCandidate + popW <= anchor.matW - 12 ? rightCandidate : Math.max(12, leftCandidate);
      popTop =
        slot === 0
          ? Math.max(anchor.top + 22, Math.min(anchor.matH - 270, anchor.top + 22))
          : Math.max(16, Math.min(anchor.matH - 270, anchor.top - 8));
    }
  }
  return isMobile ? undefined : { left: popLeft, top: popTop, width: popW };
}
