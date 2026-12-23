import { catalog, cardsForFormat } from "./services/catalog";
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
  // Art is a physical-print asset, not a source of effective rules or card text.
  // Use the first format that supplies the print (primary format first).
  const card = catalog.formats.map((format) => cardsForFormat(format)[printId]).find(Boolean);
  const alias = card?.artPrintId;
  return alias === null ? null : imageUrl(alias ?? printId, thumbnail);
}
export function byShowcase(
  a: { showcaseOrder?: number | undefined },
  b: { showcaseOrder?: number | undefined },
) {
  return (a.showcaseOrder ?? Infinity) - (b.showcaseOrder ?? Infinity);
}
