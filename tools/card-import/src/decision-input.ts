import { z } from "zod";
import type { CorrectionDecision } from "./types.js";

const text = z.string().regex(/\S/);
const identifier = text.refine((s) => s.trim() === s, "Unexpected surrounding whitespace");
const positiveId = z.number().int().safe().positive();
const instant = z
  .string()
  .datetime({ offset: true })
  .refine((s) => Number.isFinite(Date.parse(s)));
const scope = z
  .object({
    region: identifier,
    sourceSystem: identifier.optional(),
    dataset: identifier.optional(),
    language: identifier,
    printIds: z
      .array(positiveId)
      .nonempty()
      .refine((ids) => new Set(ids).size === ids.length, "Duplicate print ID"),
    effectiveFrom: instant,
    effectiveTo: instant.nullable(),
  })
  .strict();
const identity = z
  .object({
    name: text,
    yorenCode: text,
    commodityCode: text,
    collectionNumber: text,
    ruleText: text.optional(),
  })
  .strict();
const printKey = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine((s) => Number.isSafeInteger(Number(s)));
const identities = z.record(printKey, identity);
const expectedAttack = z
  .object({ abilityName: text, abilityText: text, abilityDamage: text })
  .strict();
const precondition = z
  .object({
    expectedCardName: text.optional(),
    expectedCardType: text.optional(),
    identities: identities.optional(),
    fieldPath: text,
    expectedRawValue: z.union([z.string(), z.number().finite(), z.null()]),
  })
  .strict();
const base = z
  .object({
    decisionId: identifier,
    revision: positiveId,
    status: z.enum(["draft", "approved", "superseded", "revoked"]),
    evidence: text,
    supersedesDecisionId: identifier.optional(),
    scope,
  })
  .strict();

// Only actions supported by applyDecisionsToPrint are valid at the CLI boundary.
const decision = z.discriminatedUnion("actionType", [
  base.extend({
    actionType: z.literal("reclassify_trainer_subtype"),
    scope: scope.extend({ slotOrder: z.literal(1).optional() }),
    precondition: precondition.extend({
      fieldPath: z.literal("detail.trainerType"),
      expectedRawValue: z.literal("1"),
      requireOldToolBoilerplate: z.literal(true),
      identities: z.record(printKey, identity.extend({ ruleText: text })),
    }),
    adoptedValue: z.literal("pokemon_tool"),
  }),
  base.extend({
    actionType: z.literal("interpret_cost_code12"),
    scope: scope.extend({ slotOrder: positiveId }),
    precondition: precondition.extend({
      fieldPath: z.literal("abilityCost"),
      expectedRawValue: z.literal("6,6,11,12"),
      identities,
      expectedAttack,
    }),
    adoptedValue: z
      .object({
        baseRequired: z.tuple([z.literal(6), z.literal(6), z.literal(11)]),
        extraCondition: z
          .object({
            additionalEnergyUnits: z.literal(1),
            effect: z.literal("next_opponent_turn_survive_10hp"),
          })
          .strict(),
      })
      .strict(),
  }),
  base.extend({
    actionType: z.literal("confirm_zero_cost"),
    scope: scope.extend({ slotOrder: positiveId }),
    precondition: precondition.extend({
      fieldPath: z.literal("abilityCost"),
      expectedRawValue: z.null(),
      expectedMissingness: z.literal("missing_key"),
      expectedCardType: z.literal("1"),
      identities,
      expectedAttack,
    }),
    adoptedValue: z.tuple([]),
  }),
  base.extend({
    actionType: z.literal("confirm_granted_attack"),
    scope: scope.extend({ slotOrder: z.literal(1), printIds: z.tuple([positiveId]) }),
    precondition: precondition.extend({
      fieldPath: z.literal("detail.ruleText"),
      expectedCardType: z.literal("2"),
      expectedRawValue: text,
      identities,
    }),
    adoptedValue: z.object({ name: text, cost: z.array(positiveId.max(11)).nonempty() }).strict(),
  }),
  base.extend({
    actionType: z.literal("supplement_base_field"),
    precondition: precondition.extend({
      fieldPath: z.literal("detail.retreatCost"),
      expectedMissingness: z
        .enum([
          "missing_key",
          "explicit_null",
          "empty_or_whitespace",
          "empty_array",
          "sentinel",
          "not_applicable",
          "unparseable",
        ])
        .optional(),
    }),
    adoptedValue: z.number().int().safe().nonnegative(),
  }),
  base.extend({
    actionType: z.literal("keep_raw_and_restrict"),
    precondition: precondition.extend({ fieldPath: z.string().regex(/^detail\.[A-Za-z_]\w*$/) }),
    adoptedValue: z.union([text, z.number().finite(), z.null()]),
  }),
]);
const decisionSet = z.array(decision).superRefine((items, ctx) => {
  const versions = new Set<string>();
  items.forEach(({ decisionId, revision, scope, precondition, supersedesDecisionId }, index) => {
    const reject = (message: string, ...path: string[]) =>
      ctx.addIssue({ code: "custom", message, path: [index, ...path] });
    const version = JSON.stringify([decisionId, revision]);
    if (versions.has(version)) reject("Duplicate decision revision", "revision");
    versions.add(version);
    if (supersedesDecisionId === decisionId)
      reject("A decision cannot supersede itself", "supersedesDecisionId");
    if (
      scope.effectiveTo !== null &&
      Date.parse(scope.effectiveFrom) >= Date.parse(scope.effectiveTo)
    )
      reject("Expected a non-empty effective interval", "scope", "effectiveTo");
    const reviewed = precondition.identities;
    if (reviewed && scope.printIds.some((id) => !Object.hasOwn(reviewed, id)))
      reject("Missing reviewed print identity", "precondition", "identities");
  });
});

/** A complete JSON replacement set. An empty array explicitly withdraws all decisions. */
export function parseDecisions(input: unknown): readonly CorrectionDecision[] {
  // decisionDigest hashes JSON in input key order. Validate the exact copy we return
  // because Zod rebuilds objects in schema order.
  const copy = structuredClone(input);
  decisionSet.parse(copy);
  return copy as readonly CorrectionDecision[];
}
