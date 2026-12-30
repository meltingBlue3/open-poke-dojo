import { isCardPrintId, validDraft } from "@open-poke-dojo/cards/client";
import { z } from "zod";
import { Id, TrainerIdSchema } from "./ids.js";
export const FormatSchema = z
  .string()
  .regex(/^(?:standard|expanded|era-[a-z0-9][a-z0-9._-]{0,59})$/u);
export const PrintId = z.string().refine(isCardPrintId);
export const DeckCardEntrySchema = z.strictObject({
  printId: PrintId,
  count: z.number().int().positive().max(60),
});
export const ValidateDeckRequestSchema = z.strictObject({
  format: FormatSchema,
  cards: DeckCardEntrySchema.array().max(60).refine(validDraft),
});
export const CreateDeckRequestSchema = ValidateDeckRequestSchema.extend({ name: Id.max(64) });
export const Revision = z.number().int().positive().max(2147483647);
export const CatalogScopeSchema = z.strictObject({
  catalogNamespace: z.enum(["verification", "package"]),
  contentVersion: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u),
});
export const UpdateDeckRequestSchema = CreateDeckRequestSchema.partial().extend({
  id: Id,
  expectedRevision: Revision,
});
export const DeckRecordSchema = CreateDeckRequestSchema.merge(CatalogScopeSchema).extend({
  id: Id,
  owner: TrainerIdSchema,
  revision: Revision,
});
export const ImportDeckRequestSchema = z.strictObject({
  // Preserve original line numbers in pasted text (including leading blank lines).
  code: z
    .string()
    .min(1)
    .max(8192)
    .refine((s) => s.trim().length > 0),
  format: FormatSchema,
  ...CatalogScopeSchema.partial().shape,
  formatRevision: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
});
export const ValidateDeckResponseSchema = z.strictObject({
  legal: z.boolean(),
  totalCards: z.number().int().nonnegative(),
  missingCards: PrintId.array(),
  copyViolations: Id.array(),
  formatViolations: PrintId.array(),
  radiantViolations: PrintId.array(),
  aceSpecViolations: PrintId.array(),
  prismStarViolations: Id.array(),
  noOrdinaryBasic: z.boolean(),
});
export const CreateDeckResponseSchema = DeckRecordSchema,
  UpdateDeckResponseSchema = DeckRecordSchema,
  ImportDeckResponseSchema = ValidateDeckRequestSchema.extend({
    ...CatalogScopeSchema.partial().shape,
    formatRevision: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .optional(),
    substitutions: z.array(z.string()).optional(),
  }),
  ListDecksResponseSchema = DeckRecordSchema.array(),
  DeleteDeckRequestSchema = z.strictObject({ id: Id }),
  DeleteDeckResponseSchema = z.strictObject({ deleted: z.boolean() });
export type DeckRecord = z.infer<typeof DeckRecordSchema>;
export type Format = z.infer<typeof FormatSchema>;
