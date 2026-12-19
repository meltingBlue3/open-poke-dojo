import { ContentPackageHeaderSchema } from "../schemas.js";
import { canonicalBytes, digestContent, readContentJson, type Sha256 } from "./codec.js";
import { deriveExecution } from "./profile.js";
import {
  CandidateSchema,
  ExecutionSchema,
  LedgerSchema,
  PlanSchema,
  type Authoring,
  type Ledger,
  type Plan,
  type Candidate,
  type ExecutionManifest,
} from "./schema.js";

export const candidatePaths = [
  "candidate.json",
  "ledger/index.json",
  "execution/content.json",
  "execution/plan.json",
] as const;
export type CandidateFiles = Record<(typeof candidatePaths)[number], Uint8Array>;

export function immutable<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

export function confirmedCatalogNamespace(sourceSystem: string, dataset: string, sha256: Sha256) {
  return "source/" + sha256(canonicalBytes([sourceSystem, dataset]));
}

function verifyOrigin(
  ledger: Ledger,
  { identity, scope }: Pick<Authoring, "identity" | "scope">,
  sha256: Sha256,
) {
  const { origin, confirmation } = ledger;
  if (origin.kind === "fixture") {
    if (
      identity.purpose !== "validation_only" ||
      confirmation !== null ||
      !origin.catalogNamespace.startsWith("fixture/")
    )
      throw Error("Fixture cannot establish a formal source");
    const { matrixSha256, examplesSha256, catalogNamespace } = origin;
    const bytes = canonicalBytes({
      schemaVersion: "fixture.v1",
      catalogNamespace,
      region: scope.region,
      language: scope.language,
      matrixSha256,
      examplesSha256,
      prints: ledger.records.map((r) => r.source),
    });
    if (sha256(bytes) !== origin.fixtureSha256) throw Error("Fixture digest mismatch");
  } else if (
    identity.purpose !== "formal" ||
    !confirmation ||
    origin.catalogNamespace !==
      confirmedCatalogNamespace(confirmation.sourceSystem, confirmation.dataset, sha256) ||
    confirmation.predecessorBatchId === origin.sourceBatchId ||
    (confirmation.restoredBatchId !== null &&
      (!confirmation.predecessorBatchId ||
        confirmation.restoredBatchId === confirmation.predecessorBatchId ||
        confirmation.restoredBatchId === origin.sourceBatchId ||
        (confirmation.restoredBatchId.startsWith("batch-") &&
          confirmation.restoredBatchId !== origin.materialBatchId))) ||
    (confirmation.restoredBatchId === null && origin.materialBatchId !== origin.sourceBatchId) ||
    (confirmation.restoredBatchId !== null && !origin.sourceBatchId.startsWith("rollback-"))
  ) {
    throw Error("Inconsistent confirmation");
  }
}

export function describeCandidate(
  identity: Authoring["identity"],
  ledger: Ledger,
  execution: ExecutionManifest,
  plan: Plan,
  sha256: Sha256,
): Candidate {
  const body: Candidate["body"] = {
    identity,
    scope: execution.scope,
    compatibility: execution.compatibility,
    source: { ...ledger.origin, ledgerDigest: digestContent("ledger", ledger, sha256) },
    build: {
      authoringVersion: "ledger.v1",
      compilerVersion: "compiler.v1",
      canonicalVersion: "opd.content.v1",
      templateVersion: "starter.v1",
      vocabularyVersion: "rules.v1",
      specialVersion: "none",
      dependenciesDigest: sha256(canonicalBytes(execution.dependencies)),
      executionDigest: digestContent("execution", execution, sha256),
      planDigest: digestContent("plan", plan, sha256),
    },
  };
  return { candidateDigest: digestContent("candidate", body, sha256), body };
}

export function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.byteLength === b.byteLength && a.every((v, i) => v === b[i]);
}

/** Integrity and cross-file consistency only. No approval or match authority. */
export function parseCandidate(files: CandidateFiles, sha256: Sha256) {
  if (
    Reflect.ownKeys(files).length !== candidatePaths.length ||
    candidatePaths.some(
      (path) => !Object.hasOwn(files, path) || !(files[path] instanceof Uint8Array),
    )
  )
    throw Error("Unexpected or missing candidate file");
  const candidate = CandidateSchema.parse(readContentJson(files["candidate.json"]));
  const ledger = LedgerSchema.parse(readContentJson(files["ledger/index.json"]));
  const execution = ExecutionSchema.parse(readContentJson(files["execution/content.json"]));
  const plan = PlanSchema.parse(readContentJson(files["execution/plan.json"]));
  const { identity, scope, source } = candidate.body;
  verifyOrigin(ledger, candidate.body, sha256);
  const rebuilt = deriveExecution(ledger, scope, plan, sha256);
  if (!sameBytes(canonicalBytes(rebuilt), files["execution/content.json"]))
    throw Error("Execution and source mismatch");
  const expected = describeCandidate(identity, ledger, execution, plan, sha256);
  if (!sameBytes(canonicalBytes(expected), files["candidate.json"]))
    throw Error("Candidate or referenced digest mismatch");
  const header = ContentPackageHeaderSchema.parse({
    ...identity,
    ...scope,
    candidateDigest: candidate.candidateDigest,
    sourceBatchId:
      source.kind === "confirmed" ? source.sourceBatchId : "fixture-" + source.fixtureSha256,
  });
  return immutable({ candidate, header, ledger, execution, plan });
}
export type ParsedCandidate = ReturnType<typeof parseCandidate>;
