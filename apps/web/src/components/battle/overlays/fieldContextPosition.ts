import type { OverlayAnchors } from "./overlayAnchor";

export function fieldContextPosition(coords: OverlayAnchors, slot: number, isMobile: boolean) {
  const anchor = coords.context;
  const popW = isMobile ? 250 : 228;
  let popLeft = isMobile ? 70 : 520;
  let popTop = isMobile ? 430 : 390;

  if (anchor) {
    if (isMobile) {
      popLeft = Math.max(8, Math.min(anchor.matW - popW - 8, anchor.cx - popW / 2));
      popTop = slot === 0 ? Math.max(56, anchor.top - 10) : Math.max(56, anchor.top - 180);
      if (slot === 0) {
        popTop = Math.max(56, Math.min(anchor.matH - 280, anchor.top - 170));
      }
    } else {
      const rightCandidate = anchor.right + 10;
      const leftCandidate = anchor.left - popW - 10;
      popLeft =
        rightCandidate + popW <= anchor.matW - 12 ? rightCandidate : Math.max(12, leftCandidate);
      const maxTopClearingHand = Math.max(16, anchor.matH - 325);
      const benchTop = Math.max(518, Math.min(anchor.matH - 282, anchor.top - 4));
      popTop = slot === 0 ? Math.max(16, Math.min(maxTopClearingHand, anchor.top + 8)) : benchTop;
    }
  }
  return isMobile ? undefined : { left: popLeft, top: popTop, width: popW };
}
