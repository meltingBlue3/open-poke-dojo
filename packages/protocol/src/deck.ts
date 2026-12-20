import { validDraft } from "@open-poke-dojo/cards/client";
import { z } from "zod";
import { Id, TrainerIdSchema } from "./ids.js";
export const FormatSchema = z.enum(["standard", "expanded"]);
export const PrintId = z.number().int().positive().safe();
export const DeckCardEntrySchema = z.strictObject({ printId: PrintId, count: PrintId.max(60) });
export const ValidateDeckRequestSchema = z.strictObject({
  format: FormatSchema,
  cards: DeckCardEntrySchema.array().max(60).refine(validDraft),
});
export const CreateDeckRequestSchema = ValidateDeckRequestSchema.extend({ name: Id.max(64) });
export const UpdateDeckRequestSchema = CreateDeckRequestSchema.partial().extend({ id: Id });
export const DeckRecordSchema = CreateDeckRequestSchema.extend({ id: Id, owner: TrainerIdSchema });
export const ImportDeckRequestSchema = z.strictObject({ code: Id, format: FormatSchema });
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
  ImportDeckResponseSchema = ValidateDeckRequestSchema,
  ListDecksResponseSchema = DeckRecordSchema.array(),
  DeleteDeckRequestSchema = z.strictObject({ id: Id }),
  DeleteDeckResponseSchema = z.strictObject({ deleted: z.boolean() });
export type DeckRecord = z.infer<typeof DeckRecordSchema>;
export type Format = z.infer<typeof FormatSchema>;
