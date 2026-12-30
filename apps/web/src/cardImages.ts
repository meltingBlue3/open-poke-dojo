import { formatPrintArtUrl } from "@open-poke-dojo/cards/print-id";
import { catalog, cardsForFormat } from "./services/catalog";
export function imageUrl(id: string, thumbnail = false) {
  const root = import.meta.env.VITE_CARD_ART_ROOT?.trim().replace(/\/+$/, "");
  const base = root
    ? root + "/" + (thumbnail ? "thumbs" : "webp")
    : import.meta.env.VITE_CARD_ART_BASE_URL?.trim();
  return base ? formatPrintArtUrl(base, id) : null;
}

export function catalogImage(printId: string, thumbnail = false) {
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
