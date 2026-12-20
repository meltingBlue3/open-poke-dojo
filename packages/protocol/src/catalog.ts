import { canonicalBytes, readContentJson } from "@open-poke-dojo/cards/client";
import { z } from "zod";
import { PrintId, ValidateDeckRequestSchema } from "./deck.js";
import { Id } from "./ids.js";

const revision = z.number().int().positive().max(2147483647);
export const CatalogRefSchema = z.strictObject({
  protocolVersion: z.literal(2),
  catalogNamespace: z.string().regex(/^rehearsal\/[0-9a-f]{32}$/u),
  catalogRevision: revision,
  displayRevision: z.string().regex(/^[0-9a-f]{32}$/u),
  mode: z.literal("solo_mirror"),
  format: z.literal("standard"),
});
export type CatalogRef = z.infer<typeof CatalogRefSchema>;
export const CatalogQuerySchema = CatalogRefSchema.pick({ mode: true, format: true });
const print = z.strictObject({ printId: PrintId, name: Id, available: z.boolean() });
const attribute = PrintId.max(11);
export const PublicCardSchema = z.discriminatedUnion("category", [
  print.extend({ category: z.literal("energy"), attribute }),
  print.extend({
    category: z.literal("pokemon"),
    stage: z.literal("basic"),
    attribute,
    hp: PrintId,
    retreat: z.number().int().nonnegative().safe(),
    attacks: z
      .array(z.strictObject({ id: Id, name: Id, damage: PrintId, cost: attribute.array().min(1) }))
      .min(1),
  }),
  print.extend({ category: z.literal("trainer"), subtype: z.literal("item"), text: Id }),
]);
export const PublicCatalogSchema = z.strictObject({
  ref: CatalogRefSchema,
  cards: PublicCardSchema.array()
    .min(1)
    .refine((cards) => new Set(cards.map((p) => p.printId)).size === cards.length),
});
export type PublicCatalog = z.infer<typeof PublicCatalogSchema>;
export type PublicCard = z.infer<typeof PublicCardSchema>;
export const DeckShareV2Schema = CatalogRefSchema.extend({
  cards: ValidateDeckRequestSchema.shape.cards,
});
export type DeckShareV2 = z.infer<typeof DeckShareV2Schema>;
export const SaveDeckV2Schema = DeckShareV2Schema.extend({ name: Id.max(64) });
export const UpdateDeckV2Schema = SaveDeckV2Schema.extend({ expectedDeckRevision: revision });
export const DeleteDeckV2Schema = UpdateDeckV2Schema.pick({ expectedDeckRevision: true });
export const DeckRecordV2Schema = SaveDeckV2Schema.extend({
  id: z.string().uuid(),
  deckRevision: revision,
});
export type DeckRecordV2 = z.infer<typeof DeckRecordV2Schema>;
// A presentation hint for a single seat, never a pair admission or a write input.
export const DeckListV2Schema = DeckRecordV2Schema.extend({ selectable: z.boolean() }).array();
export const DeckCheckSchema = z.strictObject({
  legal: z.boolean(),
  total: z.number().int().min(0).max(60),
  issues: z.array(
    z.strictObject({
      code: z.enum([
        "UNKNOWN_PRINT",
        "GROUP_LIMIT",
        "DECK_INVALID",
        "FORMAT_NOT_ALLOWED",
        "UNSUPPORTED_PRINT",
      ]),
      line: PrintId.max(60).optional(),
      printId: PrintId.optional(),
    }),
  ),
});
export type DeckCheck = z.infer<typeof DeckCheckSchema>;
export const ImportDeckV2Schema = z.strictObject({
  ref: CatalogRefSchema,
  code: z.string().max(4096),
});
export const ImportedDeckV2Schema = z.strictObject({
  source: DeckShareV2Schema,
  ref: CatalogRefSchema,
  check: DeckCheckSchema,
});

export function encodeDeckShare(share: DeckShareV2) {
  const bytes = canonicalBytes(DeckShareV2Schema.parse(share));
  const encoded = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
  return "OPD2-" + encoded.replace(/=+$/u, "");
}

// Decoding restores the claimed origin. Only a host with access to the
// archived public catalog can check it and assess the deck for a new game.
export function decodeDeckShare(code: string): DeckShareV2 {
  try {
    if (typeof code !== "string" || code.length > 4096 || !/^OPD2-[\w-]+$/u.test(code))
      throw Error();
    const raw = atob(code.slice(5).replaceAll("-", "+").replaceAll("_", "/"));
    const share = DeckShareV2Schema.parse(
      readContentJson(Uint8Array.from(raw, (s) => s.charCodeAt(0))),
    );
    // Also reject nonzero pad bits tolerated by permissive base64 readers.
    if (encodeDeckShare(share) !== code) throw Error();
    return share;
  } catch {
    throw Error("INVALID_SHARE");
  }
}
