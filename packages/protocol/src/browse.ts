import type { PublicCardFaces, PublicCatalog } from "./catalog.js";

/** Physical print metadata only. No gameplay identity is inferred by the discovery index. */
export interface CatalogPrintSummary {
  printId: number;
  name: string;
  category: "pokemon" | "trainer" | "energy" | "unknown";
  attribute: number | null;
  setCode: string | null;
  collectorNumber: string | null;
  mark: string | null;
}
export interface PublicCatalogBrowseRow extends CatalogPrintSummary {
  availability: "playable" | "catalog_only";
  /** Physical tournament verdict, independent of inclusion in the selected practice profile. */
  eligibility: "legal" | "illegal" | "unknown";
  artPrintId?: number | null;
  showcaseOrder?: number;
  accentHex?: string;
}
export interface PublicCatalogSelection extends Pick<
  PublicCatalog,
  "catalogNamespace" | "contentVersion"
> {
  format: string;
  formatRevision: string;
  browseRevision: string;
}
export interface PublicCatalogPage extends PublicCatalogSelection {
  rows: PublicCatalogBrowseRow[];
  total: number;
  nextCursor: string | null;
}
export type PublicCatalogBrowsePage = PublicCatalogPage;
export interface PublicCatalogLookup extends PublicCatalogSelection {
  cards: PublicCardFaces;
}
