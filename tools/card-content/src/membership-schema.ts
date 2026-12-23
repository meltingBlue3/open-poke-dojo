import { packageBodySchema } from "@open-poke-dojo/cards";
import { citation, day, policySchema, printSchema } from "@open-poke-dojo/format-policy";
import { z } from "zod";
const token = z
  .string()
  .min(1)
  .refine((s) => s.trim() === s);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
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
  evidence: citation,
  rosters: z.array(z.strictObject({ presetId: token, sha256: digest })),
  exceptions: z.array(exception),
});
const sourced = z.strictObject({
  ...basis,
  kind: z.literal("source-policy"),
  mode: z.enum(["tournament", "practice"]),
  policySha256: digest,
  factsSha256: digest,
});
export const authoringSchema = packageBodySchema.extend({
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
    .omit({ playablePrintIds: true })
    .extend({
      membership: z.discriminatedUnion("kind", [practice, sourced]),
      effectiveDefinitions: profile.shape.effectiveDefinitions.element.array(),
      bindingReview: z.strictObject({ sha256: digest, evidence: citation }),
    })
    .array()
    .min(1),
});
export type Authoring = z.infer<typeof authoringSchema>;
