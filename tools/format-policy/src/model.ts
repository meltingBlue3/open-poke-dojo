import { z } from "zod";

const text = z
  .string()
  .min(1)
  .refine((s) => s === s.trim(), "Surrounding whitespace");
const unique = (items: readonly string[]) => new Set(items).size === items.length;
const markCode = z.string().regex(/^[A-Z]$/u, "Unrecognized regulation mark");
const names = z.array(text).min(1).refine(unique, "Repeated value");
export const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((v) => {
    const t = Date.parse(v + "T00:00:00Z");
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
  }, "Invalid Gregorian date");
const window = z
  .strictObject({ from: day, until: day })
  .refine((x) => x.from < x.until, "Empty policy window");
export const citation = z.strictObject({ uri: z.string().url(), revision: text, locator: text });
const identity = z.strictObject({ key: text, revision: text });
const listFacts = z.strictObject({ observed: z.array(text).refine(unique), complete: z.boolean() });
export const printSchema = identity.extend({
  region: text,
  language: text,
  evidence: z.array(citation).min(1),
  // "by" proves existence no later than a date; it cannot prove absence beforehand.
  release: z.strictObject({ kind: z.enum(["on", "by"]), date: day, evidence: citation }).optional(),
  // A reviewed catalogue cohort is evidence for practice on/after the sale
  // date only. It is never proof of an exact physical print release.
  practiceProduct: z
    .strictObject({
      saleOn: day,
      series: text.optional(),
      completeAbilities: z.boolean(),
      evidence: z.array(citation).min(1),
    })
    .optional(),
  name: text.optional(),
  series: text.optional(),
  product: text.optional(),
  number: text.optional(),
  // Explicit null is reviewed evidence that there is no mark. Omission is unknown.
  mark: markCode.nullable().optional(),
  abilities: listFacts.optional(),
  attacks: listFacts.optional(),
});
const where = z
  .strictObject({
    key: text.optional(),
    revision: text.optional(),
    name: text.optional(),
    seriesIn: names.optional(),
    product: text.optional(),
    number: text.optional(),
    numberForm: z.literal("30th-promo-three-digits").optional(),
    markIn: z.array(markCode).min(1).refine(unique).optional(),
    hasMark: z.boolean().optional(),
    ability: text.optional(),
    attack: text.optional(),
  })
  .refine((x) => Object.values(x).some((v) => v !== undefined), "Empty policy selector");
const rule = z
  .strictObject({
    id: text,
    kind: z.enum(["allow", "ban", "official_reprint"]),
    where,
    evidence: citation,
    window: window.optional(),
  })
  .refine(
    (r) =>
      r.kind !== "official_reprint" ||
      !!((r.where.key && r.where.revision) || (r.where.name && r.where.product && r.where.number)),
    "Reprint requires an exact print or name/product/number",
  );
const proxy = z
  .strictObject({
    id: text,
    print: identity,
    witness: identity,
    // Only an explicitly reviewed later-art practice substitute may cite a
    // dated catalogue witness instead of a strictly legal physical print.
    // Both catalogue dates and the authored rule identity are pinned.
    catalogWitness: z
      .strictObject({
        subjectSaleOn: day,
        witnessSaleOn: day,
        definitionId: text,
      })
      .refine((v) => v.witnessSaleOn < v.subjectSaleOn, "Witness must precede later print")
      .optional(),
    evidence: citation,
    window: window.optional(),
  })
  .refine((p) => p.print.key !== p.witness.key, "Cannot substitute the same print");
export const policySchema = z
  .strictObject({
    id: text,
    revision: text,
    region: text,
    language: text,
    window,
    evidence: citation,
    allowCoverage: z.enum(["closed", "partial"]),
    banCoverage: z.enum(["closed", "partial"]),
    rules: z.array(rule),
    practiceReprints: z.array(proxy),
  })
  .superRefine((p, ctx) => {
    if (!unique([...p.rules, ...p.practiceReprints].map((x) => x.id)))
      ctx.addIssue({ code: "custom", message: "Duplicate clause ID" });
    for (const entry of [...p.rules, ...p.practiceReprints]) {
      if (
        entry.window &&
        (entry.window.from < p.window.from || entry.window.until > p.window.until)
      )
        ctx.addIssue({
          code: "custom",
          message: "Clause outside reviewed policy window: " + entry.id,
        });
    }
    if (!unique(p.practiceReprints.map((x) => JSON.stringify([x.print.key, x.print.revision]))))
      ctx.addIssue({ code: "custom", message: "Ambiguous practice reprint witness" });
  });
export const printTable = z
  .array(printSchema)
  .min(1)
  .refine((prints) => unique(prints.map((p) => p.key)), "Ambiguous print key");
export const modeSchema = z.enum(["tournament", "practice"]);
export const requestSchema = z
  .strictObject({
    mode: modeSchema,
    on: day,
    key: text,
    policy: policySchema,
    prints: printTable,
  })
  .superRefine((v, ctx) => {
    if (!v.prints.some((p) => p.key === v.key))
      ctx.addIssue({ code: "custom", message: "Missing subject print" });
  });
export type Policy = z.infer<typeof policySchema>;
export type PrintFacts = z.infer<typeof printSchema>;
export type Evidence = z.infer<typeof citation>;
export type Request = z.infer<typeof requestSchema>;
export type Rule = Policy["rules"][number];
