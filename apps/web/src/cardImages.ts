import { CARD_CATALOG } from "./services/catalog";
export function imageUrl(id: number, thumbnail = false) {
  const root = import.meta.env.VITE_CARD_ART_ROOT?.trim().replace(/\/+$/, "");
  if (!root) {
    const base = import.meta.env.VITE_CARD_ART_BASE_URL?.trim().replace(/\/+$/, "");
    if (!base) return null;
    return base.includes("{printId}")
      ? base.replaceAll("{printId}", String(id))
      : `${base}/${id}.webp`;
  }
  return `${root}/${thumbnail ? "thumbs" : "webp"}/${id}.webp`;
}

export function catalogImage(printId: number, thumbnail = false) {
  const alias = CARD_CATALOG[printId]?.artPrintId;
  return alias === null ? null : imageUrl(alias ?? printId, thumbnail);
}
export function byShowcase(a: { printId: number }, b: { printId: number }) {
  return (
    (CARD_CATALOG[a.printId]?.showcaseOrder ?? Infinity) -
    (CARD_CATALOG[b.printId]?.showcaseOrder ?? Infinity)
  );
}
