/** React 19 callback ref for horizontal card strips, or bind explicitly for a shared hit area. */
export function bindHorizontalWheel(el: HTMLElement | null, target = el) {
  if (!el || !target) return;
  const onWheel = (event: WheelEvent) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.shiftKey ||
      Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
      el.scrollWidth <= el.clientWidth
    )
      return;
    event.preventDefault();
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? el.clientWidth
          : 1;
    el.scrollLeft += event.deltaY * unit;
  };
  target.addEventListener("wheel", onWheel, { passive: false });
  return () => target.removeEventListener("wheel", onWheel);
}
