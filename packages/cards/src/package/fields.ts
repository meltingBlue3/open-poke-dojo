import { isCardPrintId } from "../print-id.js";
import { z } from "zod";
import { identifier } from "./definition.js";

const color = z.string().regex(/^#[a-fA-F0-9]{6}$/u);
export const printId = z.string().refine(isCardPrintId);
export const formatId = z.string().regex(/^(?:standard|expanded|era-[a-z0-9][a-z0-9._-]{0,59})$/u);
export const formatInfo = z.strictObject({
  id: formatId,
  name: z.string().trim().min(1).max(64),
  shortName: z.string().trim().min(1).max(24).optional(),
  eraId: z.string().trim().min(1).max(128).optional(),
  startsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .optional(),
  toolsAreItems: z.literal(true).optional(),
  legalMarks: z.array(z.string().trim().min(1).max(16)).min(1).max(20).optional(),
  audience: z.enum(["public", "internal"]).optional(),
});
export const print = z.strictObject({
  printId,
  setCode: z.string().min(1).optional(),
  productAliases: z.array(identifier).min(1).max(16).optional(),
  collectorNumber: z.string().min(1).optional(),
  accentHex: color.optional(),
  text: z.string().optional(),
  slotText: z.record(identifier, z.string()).optional(),
});
export const preset = z.strictObject({
  id: identifier,
  name: z.string().min(1).max(64),
  accentHex: color,
  format: formatId,
  cards: z
    .array(z.strictObject({ printId, count: z.number().int().positive().max(60) }))
    .min(1)
    .max(60),
});
