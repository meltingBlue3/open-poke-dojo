import { canonicalBytes, readContentJson } from "@open-poke-dojo/cards/client";
import type { CardCatalogEntry, Format, FormatInfo } from "@open-poke-dojo/cards";
import { z } from "zod";
import { ValidateDeckRequestSchema, CatalogScopeSchema, Revision, FormatSchema } from "./deck.js";
import { Id } from "./ids.js";

export * from "./browse.js";

export type PublicCardFaces = Record<number, CardCatalogEntry>;
export interface PublicCatalog extends z.infer<typeof CatalogScopeSchema> {
  browseRevision?: string;
  formats: Format[];
  formatMeta: Record<Format, FormatInfo>;
  /** Per-format public representation revisions, when served by a validating catalog. */
  formatRevisions?: Record<Format, string>;
}
export interface PublicFormatCatalog extends z.infer<typeof CatalogScopeSchema> {
  format: Format;
  cards: PublicCardFaces;
  formatRevision?: string;
}
const selection = z.strictObject({ deckId: Id, revision: Revision });
export const MirrorRequestSchema = CatalogScopeSchema.extend({
  requestId: Id.max(200),
  format: FormatSchema,
  A: selection,
  B: selection,
  spectators: z.boolean().default(false),
});
export type MirrorRequest = z.infer<typeof MirrorRequestSchema>;
const shareSchema = ValidateDeckRequestSchema.merge(CatalogScopeSchema);
export type DeckShare = z.infer<typeof shareSchema>;

export function encodeDeckShare(share: DeckShare) {
  const bytes = canonicalBytes(shareSchema.parse(share));
  const encoded = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
  return "OPD2-" + encoded.replace(/=+$/u, "");
}

// Import still requires matching the active catalog and checking the deck.
export function decodeDeckShare(code: string): DeckShare {
  try {
    if (typeof code !== "string" || code.length > 8192 || !/^OPD2-[\w-]+$/u.test(code))
      throw Error();
    const raw = atob(code.slice(5).replaceAll("-", "+").replaceAll("_", "/"));
    const share = shareSchema.parse(readContentJson(Uint8Array.from(raw, (s) => s.charCodeAt(0))));
    // Also reject nonzero pad bits tolerated by permissive base64 readers.
    if (encodeDeckShare(share) !== code) throw Error();
    return share;
  } catch {
    throw Error("INVALID_SHARE");
  }
}
