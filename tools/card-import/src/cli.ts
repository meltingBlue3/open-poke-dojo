import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseDecisions } from "./decision-input.js";
import path from "node:path";
import { parseArgs } from "node:util";
import { AtomicHandoffStore, type HandoffAttemptResult } from "./handoff.js";
import { runCardPipeline, writeBatchArtifacts } from "./pipeline.js";
import { SourceScopeSchema, REFERENCE_09 } from "./scope.js";
import type { SourceScopeDeclaration } from "./types.js";

const stringOption = { type: "string" } as const;
const booleanOption = { type: "boolean" } as const;
const options = {
  db: stringOption,
  out: stringOption,
  scope: stringOption,
  "verify-09": stringOption,
  "handoff-id": stringOption,
  predecessor: stringOption,
  "validation-only": booleanOption,
  "checkpoint-dir": stringOption,
  decisions: stringOption,
  status: booleanOption,
  ack: stringOption,
  read: stringOption,
  rollback: stringOption,
  reviewer: stringOption,
  reason: stringOption,
  "target-digest": stringOption,
  help: booleanOption,
} as const;
const base = process.env["INIT_CWD"] || process.cwd();
const resolve = (p: string) => path.resolve(base, p);
function readJson(p: string): unknown {
  return JSON.parse(readFileSync(resolve(p), "utf8"));
}
function required(value: string | undefined, name: string) {
  if (!value?.trim()) throw new Error("Missing --" + name);
  return value;
}
function print(data: unknown) {
  console.log(JSON.stringify(data));
}
function report(result: HandoffAttemptResult) {
  if (!result.record) throw new Error(result.status + " " + result.reason);
  const { batchId, handoffId, manifestSha256, materialBatchId } = result.record;
  print({ status: result.status, batchId, handoffId, manifestSha256, materialBatchId });
}

function parseArguments() {
  const { values: a, tokens } = parseArgs({ options, strict: true, tokens: true });
  const inputs = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") throw new Error("Unexpected argument");
    if (inputs.has(token.name) || token.value?.trim() === "")
      throw new Error("Duplicate or empty --" + token.name);
    inputs.add(token.name);
  }
  function allow(...allowed: string[]) {
    for (const name of inputs)
      if (name !== "out" && !allowed.includes(name))
        throw new Error("Incompatible option --" + name);
  }
  return { a, allow };
}
type Arguments = ReturnType<typeof parseArguments>["a"];
type AllowOptions = ReturnType<typeof parseArguments>["allow"];

function help(a: Arguments, allow: AllowOptions) {
  if (a.help) {
    allow("help");
    console.log(
      "pnpm card-import --db FILE [--verify-09 MATRIX] [--scope FILE] [--validation-only | --handoff-id ID] [--predecessor BATCH] [--decisions FILE] [--checkpoint-dir DIR] [--out DIR]",
    );
    console.log("pnpm card-import [--status | --read BATCH | --ack ID] [--out DIR]");
    console.log(
      "pnpm card-import --rollback BATCH --predecessor CURRENT --target-digest SHA256 --reviewer NAME --reason TEXT --handoff-id ID [--out DIR]",
    );
    return true;
  }
  return false;
}

function handleStatusCommands(a: Arguments, allow: AllowOptions, out: string) {
  if (a.status) {
    allow("status");
    print(new AtomicHandoffStore(out).getStatus());
    return true;
  }
  if (a.ack) {
    allow("ack");
    if (!new AtomicHandoffStore(out).markDelivered(a.ack)) throw new Error("Unknown handoff id");
    print({ status: "delivered", handoffId: a.ack });
    return true;
  }
  if (a.read) {
    allow("read");
    const r = new AtomicHandoffStore(out).openReadHandle(a.read);
    if (!r) throw new Error("Unknown batch id");
    print({
      batchId: r.batchId,
      materialBatchId: r.materialBatchId,
      manifestSha256: r.manifestSha256,
      verdicts: r.manifest.verdicts,
      prints: r.archives.length,
      dependencies: r.reverseDependencies.length,
    });
    return true;
  }
  return false;
}

function handleRollback(a: Arguments, allow: AllowOptions, out: string) {
  if (a.rollback) {
    allow("rollback", "predecessor", "target-digest", "reviewer", "reason", "handoff-id");
    report(
      new AtomicHandoffStore(out).rollbackToBatch({
        targetBatchId: a.rollback,
        expectedPredecessorBatchId: required(a.predecessor, "predecessor"),
        handoffId: required(a["handoff-id"], "handoff-id"),
        confirmedAt: new Date().toISOString(),
        review: {
          targetDigest: required(a["target-digest"], "target-digest"),
          reason: required(a.reason, "reason"),
          reviewer: required(a.reviewer, "reviewer"),
        },
      }),
    );
    return true;
  }
  return false;
}

function validateScope(a: Arguments, validation: boolean): SourceScopeDeclaration {
  if (validation && a["handoff-id"]) throw new Error("Validation cannot have a handoff id");
  if (!validation && !a.scope && !a["verify-09"])
    throw new Error(
      "Formal import requires an attested --scope or the pinned --verify-09 baseline",
    );
  if (a["checkpoint-dir"] && a.predecessor)
    throw new Error("Incremental control runs cannot reuse checkpoints");
  // Only the frozen reference may omit an external scope in a formal run.
  return a.scope
    ? (SourceScopeSchema.parse(readJson(a.scope)) as SourceScopeDeclaration)
    : {
        sourceSystem: REFERENCE_09.sourceSystem,
        dataset: REFERENCE_09.dataset,
        region: REFERENCE_09.region,
        language: REFERENCE_09.language,
        scopeKind: "full_snapshot",
        completeCredential: validation || !!a["verify-09"],
        effectiveAt: "2026-12-16T00:00:00Z",
      };
}

function importInputs(a: Arguments, allow: AllowOptions, out: string) {
  allow(
    "db",
    "scope",
    "verify-09",
    "handoff-id",
    "predecessor",
    "validation-only",
    "checkpoint-dir",
    "decisions",
  );
  const sqlitePath = resolve(required(a.db, "db"));
  const validation = !!a["validation-only"];
  const scope = validateScope(a, validation);
  const decisions = a.decisions ? parseDecisions(readJson(a.decisions)) : undefined;
  const predecessor = a.predecessor;
  const store = predecessor || !validation ? new AtomicHandoffStore(out) : undefined;
  const prior = predecessor ? store!.loadBatch(predecessor) : undefined;
  const historicalWithdrawnIds = new Set<number>();
  if (prior)
    for (const record of store!.getHistory()) {
      for (const id of record.changes.withdrawnPrintIds) historicalWithdrawnIds.add(id);
      if (record.batchId === predecessor) break;
    }
  const result = runCardPipeline({
    sqlitePath,
    scope,
    purpose: validation ? "validation_only" : "formal",
    ...(a["verify-09"] ? { matrix09Path: resolve(a["verify-09"]) } : {}),
    ...(a["checkpoint-dir"] ? { checkpointDir: resolve(a["checkpoint-dir"]) } : {}),
    ...(decisions ? { decisions } : {}),
    ...(prior ? { previous: prior, historicalWithdrawnIds } : {}),
  });
  return { result, scope, validation, predecessor, store };
}
type ImportResult = ReturnType<typeof importInputs>;

function importSummary({ result, scope }: ImportResult) {
  const { manifest, verification, catalog } = result;
  return {
    candidate: manifest.batchId,
    effectiveAt: scope.effectiveAt,
    verdicts: manifest.verdicts,
    prints: catalog.totalPrints,
    rawNames: catalog.totalRawNames,
    slots: catalog.totalSlotRefs,
    positions: catalog.totalExactCatalogPositions,
    digests: manifest.digests,
    matrixDiffSha256: verification.matrixDiffSha256,
    strategy: verification.strategy,
    recomputed: verification.recomputed.length,
    reused: verification.reused.length,
    gates: manifest.gates,
  };
}
type ImportSummary = ReturnType<typeof importSummary>;

function reportRejected({ result, scope }: ImportResult, out: string, summary: ImportSummary) {
  const { manifest, verification } = result;
  const diagnostics = path.join(out, "diagnostics");
  mkdirSync(diagnostics, { recursive: true });
  const reportPath = path.join(diagnostics, manifest.batchId + "-" + randomUUID() + ".json");
  const check = result.matrix09Check;
  writeFileSync(
    reportPath,
    JSON.stringify({
      ...summary,
      status: "rejected",
      scope,
      sourceSnapshotId: result.snapshot.sourceSnapshotId,
      differences: verification.differences,
      issues: result.issues,
      matrix: check
        ? {
            baseline: check.baselineMismatches,
            added: check.addedPrints,
            missing: check.missingPrints,
            counts: check.slotCountMismatches,
            members: check.memberMismatches,
            signals: check.ruleSignalMismatches,
            positions: Object.entries(check.slotMembers).filter(
              ([, m]) => m.differences.length || m.rawDifferences.length || m.memberId === null,
            ),
          }
        : null,
    }) + "\n",
    { flag: "wx" },
  );
  console.error(JSON.stringify({ ...summary, status: "rejected", reportPath }));
  process.exitCode = 1;
}
function finishImport(a: Arguments, run: ImportResult, out: string) {
  const { result, validation, predecessor, store } = run;
  const { manifest } = result;
  const summary = importSummary(run);
  if (result.batchIntegrity !== "valid") {
    reportRejected(run, out, summary);
    return;
  }
  if (validation) {
    print({ ...summary, status: "validation_only", directory: writeBatchArtifacts(result, out) });
    return;
  }
  const response = store!.confirmHandoff({
    result,
    handoffId: a["handoff-id"] ?? "handoff-" + manifest.batchId,
    expectedPredecessorBatchId: predecessor ?? null,
    confirmedAt: new Date().toISOString(),
  });
  if (!response.record) throw new Error(response.status + " " + response.reason);
  const { batchId, handoffId, manifestSha256 } = response.record;
  print({ ...summary, status: response.status, batchId, handoffId, manifestSha256 });
}

function main() {
  const { a, allow } = parseArguments();
  if (help(a, allow)) return;
  const out = resolve(a.out ?? "artifacts/card-batches");
  if (handleStatusCommands(a, allow, out) || handleRollback(a, allow, out)) return;
  finishImport(a, importInputs(a, allow, out), out);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
