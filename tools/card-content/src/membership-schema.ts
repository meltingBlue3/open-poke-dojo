import { packageBodySchema, type PackageBody } from "@open-poke-dojo/cards";
import {
  citation,
  day,
  policySchema,
  printSchema,
  type Evidence,
  type Policy,
  type PrintFacts,
} from "@open-poke-dojo/format-policy";
import { z } from "zod";

export interface PracticeException {
  printId: string;
  gameplayId: string;
  setCode: string;
  collectorNumber: string;
  evidence: Evidence;
}
export type FormatMembership =
  | {
      kind: "reviewed-practice";
      policyId: string;
      revision: string;
      asOf: string;
      note: string;
      evidence?: Evidence | undefined;
      rosters: string[];
      exceptions: PracticeException[];
    }
  | {
      kind: "source-policy";
      policyId: string;
      revision: string;
      asOf: string;
      mode: "tournament" | "practice";
      presetPracticePool?: true | undefined;
    };
export type AuthoringFormat = Omit<
  PackageBody["formats"][number],
  "playablePrintIds" | "effectiveDefinitions"
> & {
  membership: FormatMembership;
  definitionOverrides?: { gameplayId: string; definitionId: string }[] | undefined;
};
export interface Authoring extends Omit<PackageBody, "formats"> {
  reviewedDefinitions: string[];
  eligibility: {
    policies: Policy[];
    facts: { printId: string; gameplayId: string; facts: PrintFacts }[];
  };
  formats: AuthoringFormat[];
}

const token = z
  .string()
  .min(1)
  .refine((s) => s.trim() === s);
const definitionId =
  packageBodySchema.shape.formats.element.shape.effectiveDefinitions.element.shape.definitionId;
const profile = packageBodySchema.shape.formats.element;
const rawPrintShape = packageBodySchema.shape.prints.element;
export const printShape: z.ZodType<PackageBody["prints"][number]> = rawPrintShape;
export const revisionSchema: z.ZodType<PackageBody["revisions"][number]> =
  packageBodySchema.shape.revisions.element;
const exception = rawPrintShape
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
export const authoringSchema: z.ZodType<Authoring> = packageBodySchema.extend({
  reviewedDefinitions: definitionId.array(),
  eligibility: z.strictObject({
    policies: policySchema.array(),
    facts: z
      .strictObject({
        printId: rawPrintShape.shape.printId,
        gameplayId: rawPrintShape.shape.gameplayId,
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
}) as z.ZodType<Authoring>;
