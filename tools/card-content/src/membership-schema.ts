import { packageBodySchema } from "@open-poke-dojo/cards";
import { citation, day, policySchema, printSchema } from "@open-poke-dojo/format-policy";
import { z } from "zod";
const token = z
  .string()
  .min(1)
  .refine((s) => s.trim() === s);
const definitionId =
  packageBodySchema.shape.formats.element.shape.effectiveDefinitions.element.shape.definitionId;
const profile = packageBodySchema.shape.formats.element;
export const printShape = packageBodySchema.shape.prints.element;
const exception = printShape
  .pick({ printId: true, gameplayId: true, setCode: true, collectorNumber: true })
  .required()
  .extend({ evidence: citation });
const basis = { policyId: token, revision: token, asOf: day };
const practice = z.strictObject({
  ...basis,
  kind: z.literal("reviewed-practice"),
  note: token,
  evidence: citation.optional(),
  rosters: token.array(),
  exceptions: z.array(exception),
});
const sourced = z.strictObject({
  ...basis,
  kind: z.literal("source-policy"),
  mode: z.enum(["tournament", "practice"]),
  // Opt-in publication boundary for a curated practice release; never a grant of legality.
  presetPracticePool: z.literal(true).optional(),
});
export const authoringSchema = packageBodySchema.extend({
  reviewedDefinitions: definitionId.array(),
  eligibility: z.strictObject({
    policies: policySchema.array(),
    facts: z
      .strictObject({
        printId: printShape.shape.printId,
        gameplayId: printShape.shape.gameplayId,
        facts: printSchema,
      })
      .array(),
  }),
  formats: profile
    .omit({ playablePrintIds: true, effectiveDefinitions: true })
    .extend({
      membership: z.discriminatedUnion("kind", [practice, sourced]),
      definitionOverrides: profile.shape.effectiveDefinitions.element.array().optional(),
    })
    .array()
    .min(1),
});
export type Authoring = z.infer<typeof authoringSchema>;
