import type { EnergyAttributeCode } from "@open-poke-dojo/engine";
import { z } from "zod";
import { RunPurposeSchema, PipelineMaterialsSchema } from "../schemas.js";

export const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u);
export const text = z
  .string()
  .min(1)
  .max(4096)
  .refine((v) => !!v.trim());
export const sha = z.string().regex(/^[a-f0-9]{64}$/u);
export const positive = z.number().int().positive().safe();
const natural = z.number().int().nonnegative().safe();
const energy = positive.max(11).transform((n) => n as EnergyAttributeCode);
const basicEnergy = positive.max(9).transform((n) => n as EnergyAttributeCode);
const mode = z.enum(["solo_mirror", "ai_practice", "friend_room", "online_matchmaking"]);
export const instant = z.string().datetime({ precision: 3 });
const namespace = z.string().regex(/^(?:fixture|source)\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u);

export const IdentitySchema = z
  .strictObject({
    schemaVersion: z.literal("opd.content.v1"),
    packageSeries: id,
    revision: id,
    purpose: RunPurposeSchema,
    predecessorRevision: id.nullable(),
    predecessorDigest: sha.nullable(),
    specVersion: z.literal("12.v1"),
  })
  .refine(
    (x) =>
      (x.predecessorRevision === null) === (x.predecessorDigest === null) &&
      x.revision !== x.predecessorRevision,
    "invalid predecessor",
  );
export const ScopeSchema = z
  .strictObject({
    region: z.literal("CN"),
    language: z.literal("zh-CN"),
    format: z.enum(["standard", "expanded"]),
    modes: z.array(mode).min(1).max(4),
    effectiveFrom: instant,
    effectiveUntil: instant.nullable(),
    timeZone: z.literal("Asia/Shanghai"),
    rulesetVersion: z.literal("standard-stage3"),
    rulingsDigest: sha,
    legalityDigest: sha,
  })
  .refine(
    (x) => x.effectiveUntil === null || x.effectiveFrom < x.effectiveUntil,
    "empty effective interval",
  );

const weakness = z.strictObject({ attribute: energy, factor: z.literal(2) }).nullable();
export const SourcePrintSchema = z.strictObject({
  printId: positive,
  name: text,
  slotKey: text,
  memberId: id,
  originalOrder: z.literal(1),
  sourceFieldPath: text,
  rawText: z.string().max(16384).nullable(),
  facts: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("basic_energy"), attribute: basicEnergy }),
    z.strictObject({
      kind: z.literal("basic_attack"),
      hp: positive,
      attribute: energy,
      weakness,
      resistance: z.null(),
      retreat: natural,
      attackName: text,
      cost: z.array(energy).min(1).max(64),
      damage: positive,
    }),
    z.strictObject({ kind: z.literal("discard_search"), subtype: z.literal("item"), text }),
  ]),
});
export type SourcePrint = z.infer<typeof SourcePrintSchema>;
export const FixtureSchema = z.strictObject({
  schemaVersion: z.literal("fixture.v1"),
  catalogNamespace: namespace,
  region: z.literal("CN"),
  language: z.literal("zh-CN"),
  matrixSha256: sha,
  examplesSha256: sha,
  prints: z.array(SourcePrintSchema).min(1),
});
const EntrySchema = z.strictObject({
  printId: positive,
  slotKey: text,
  memberId: id,
  sourceRecordSha256: sha,
  gameplayId: id,
  definitionId: id,
  definitionRevision: id,
  slotId: id,
  slotRevision: id,
  callSiteId: id,
  restrictionGroupId: id,
  template: z.enum(["basic_energy", "basic_attack", "discard_search"]),
  author: text,
  reviewRef: text,
  reviewSha256: sha,
  caseIds: z.array(id).min(1),
});
export const CaseKeySchema = z.strictObject({
  caseId: id,
  branch: id,
  scope: mode,
  expectedRevision: id,
});
export const PlanSchema = z.strictObject({
  schemaVersion: z.literal("plan.v1"),
  cases: z
    .array(
      CaseKeySchema.extend({
        expectedSha256: sha,
        expectedRef: text,
        environment: id,
        restorePoint: id,
        randomInput: id,
        observers: z.array(z.enum(["A", "B", "spectator", "public_replay"])).length(4),
        assertions: z.array(z.enum(["facts", "state", "permissions", "visibility"])).length(4),
        blockedPrints: z.array(positive).min(1),
      }),
    )
    .min(1),
});
export type Plan = z.infer<typeof PlanSchema>;
export const AuthoringSchema = z.strictObject({
  identity: IdentitySchema,
  scope: ScopeSchema,
  entries: z.array(EntrySchema).min(1),
  plan: PlanSchema,
});
const batchId = z.string().regex(/^(batch|rollback)-[a-f0-9]{40}$/u);
const proof = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("fixture"),
    catalogNamespace: namespace,
    fixtureSha256: sha,
    matrixSha256: sha,
    examplesSha256: sha,
  }),
  z.strictObject({
    kind: z.literal("confirmed"),
    catalogNamespace: namespace,
    sourceBatchId: batchId,
    materialBatchId: z.string().regex(/^batch-[a-f0-9]{40}$/u),
    handoffId: text,
    manifestSha256: sha,
    sourceSnapshotId: z.string().regex(/^snap-[a-f0-9]{16}$/u),
  }),
]);
export const LedgerSchema = z.strictObject({
  schemaVersion: z.literal("ledger.v1"),
  origin: proof,
  confirmation: z
    .strictObject({
      sourceSystem: text,
      dataset: text,
      effectiveAt: z.string().datetime({ offset: true }),
      reviewer: text,
      reason: text,
      predecessorBatchId: batchId.nullable(),
      restoredBatchId: batchId.nullable(),
      receiptSha256: sha,
      materials: PipelineMaterialsSchema,
    })
    .nullable(),
  records: z.array(z.strictObject({ entry: EntrySchema, source: SourcePrintSchema })).min(1),
});
export type Ledger = z.infer<typeof LedgerSchema>;
export type Scope = z.infer<typeof ScopeSchema>;
export type Authoring = z.infer<typeof AuthoringSchema>;

export const CompatibilitySchema = z.strictObject({
  engineVersion: id,
  stateSchemaVersion: id,
  rngVersion: id,
  protocolVersion: id,
  projectionVersion: id,
  replayVersion: id,
  positionVersion: id,
  capabilities: z.array(id).min(1),
});
export const BuildSchema = z.strictObject({
  authoringVersion: z.literal("ledger.v1"),
  compilerVersion: z.literal("compiler.v1"),
  canonicalVersion: z.literal("opd.content.v1"),
  templateVersion: z.literal("starter.v1"),
  vocabularyVersion: z.literal("rules.v1"),
  specialVersion: z.literal("none"),
  dependenciesDigest: sha,
  executionDigest: sha,
  planDigest: sha,
});
export const CandidateSchema = z.strictObject({
  candidateDigest: sha,
  body: z.strictObject({
    identity: IdentitySchema,
    source: z.discriminatedUnion("kind", [
      proof.options[0].extend({ ledgerDigest: sha }),
      proof.options[1].extend({ ledgerDigest: sha }),
    ]),
    scope: ScopeSchema,
    build: BuildSchema,
    compatibility: CompatibilitySchema,
  }),
});
export type Candidate = z.infer<typeof CandidateSchema>;

// This starter profile accepts only the lossless subset implemented by the engine.
// Adding an effect requires a new schema, compiler mapping and independent cases.
const rule = z.discriminatedUnion("category", [
  z.strictObject({
    category: z.literal("energy"),
    basic: z.literal(true),
    provides: z.tuple([basicEnergy]),
  }),
  z.strictObject({
    category: z.literal("pokemon"),
    basic: z.literal(true),
    stage: z.literal("basic"),
    hp: positive,
    attribute: energy,
    weakness,
    resistance: z.null(),
    retreat: natural,
    abilities: z.tuple([]),
    attacks: z.tuple([
      z.strictObject({ id, name: text, cost: z.array(energy).min(1), damage: positive }),
    ]),
  }),
  z.strictObject({
    category: z.literal("trainer"),
    subtype: z.literal("item"),
    requires: z.literal("deck"),
    effect: z.tuple([
      z.strictObject({ kind: z.literal("pay_discard_cost"), count: z.literal(2) }),
      z.strictObject({
        kind: z.literal("search_deck"),
        filter: z.literal("pokemon"),
        max: z.literal(1),
        reveal: z.literal(true),
      }),
      z.strictObject({ kind: z.literal("shuffle_deck") }),
      z.strictObject({ kind: z.literal("dispose_in_use") }),
    ]),
  }),
]);
export const ExecutionSchema = z.strictObject({
  schemaVersion: z.literal("execution.v1"),
  catalogNamespace: namespace,
  scope: ScopeSchema,
  compatibility: CompatibilitySchema,
  rules: z.strictObject({
    version: id,
    deckSize: z.literal(60),
    prizeCount: z.literal(6),
    benchSize: z.literal(5),
    copyLimit: z.literal(4),
    format: z.enum(["standard", "expanded"]),
  }),
  prints: z
    .array(
      z.strictObject({
        printId: positive,
        gameplayId: id,
        definitionId: id,
        definitionRevision: id,
        category: z.enum(["energy", "pokemon", "trainer"]),
        name: text,
        publicText: text.nullable(),
        restrictionGroupId: id,
      }),
    )
    .min(1),
  definitions: z
    .array(
      z.strictObject({
        gameplayId: id,
        definitionId: id,
        definitionRevision: id,
        slotId: id,
        slotRevision: id,
        callSiteId: id,
        rule,
        positions: z
          .array(
            z.strictObject({
              stepId: id,
              branch: z.literal("root"),
              nodeIndex: natural.nullable(),
            }),
          )
          .min(1),
        origin: z.literal("native"),
        grants: z.tuple([]),
        borrowable: z.tuple([]),
        rewrites: z.tuple([]),
      }),
    )
    .min(1),
  restrictions: z
    .array(
      z.strictObject({
        restrictionGroupId: id,
        unit: z.literal("card"),
        subject: z.literal("deck"),
        limit: z.literal(4).nullable(),
      }),
    )
    .min(1),
  dependencies: z.array(z.strictObject({ slotId: id, capability: id })).min(1),
  excludedCombinations: z.tuple([]),
});
export type ExecutionManifest = z.infer<typeof ExecutionSchema>;
