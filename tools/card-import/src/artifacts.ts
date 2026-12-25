import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { PipelineBatchManifestSchema, type PipelineBatchManifest } from "@open-poke-dojo/cards";
import { buildLineage } from "./lineage.js";
import { assertIssued, archiveDigest, digestRows, recordVerifiedRead } from "./proof.js";
import { freezeSourceSnapshot } from "./snapshot.js";
import type {
  PipelineResult,
  RawCardRow,
  NormalizedPrintArchive,
  ReverseDependencyEdge,
} from "./types.js";

const manifestFile = "01-batch-manifest.json";
const files = [
  "02-raw-index.jsonl",
  "03-print-archives.jsonl",
  "04-source-fragments.jsonl",
  "05-reverse-dependencies.jsonl",
  "06-issues-and-decisions.json",
  "07-reconciliation-handoff.json",
] as const;
type MaterialName = (typeof files)[number];
type Materials = Record<MaterialName, string>;

export function artifactDirectory(base: string, id: string, validation = false): string {
  if (!/^batch-[0-9a-f]{40}$/u.test(id)) throw new Error("Invalid candidate id");
  return path.join(base, validation ? "validation" : "candidates", id);
}

// Write and hash the same bytes; buffer small JSONL records without assembling a whole file.
function writeMaterial(location: string, payloads: Iterable<unknown>): string {
  const hash = createHash("sha256");
  const fd = fs.openSync(location, "wx");
  try {
    let buffer = "";
    const flush = () => {
      if (!buffer) return;
      const bytes = Buffer.from(buffer, "utf8");
      let offset = 0;
      while (offset < bytes.length)
        offset += fs.writeSync(fd, bytes, offset, bytes.length - offset);
      hash.update(bytes);
      buffer = "";
    };
    for (const payload of payloads) {
      buffer += JSON.stringify(payload) + "\n";
      if (buffer.length > 128 * 1024) flush();
    }
    flush();
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function fileDigest(file: string): string {
  const hash = createHash("sha256");
  const buf = Buffer.allocUnsafe(256 * 1024);
  const fd = fs.openSync(file, "r");
  try {
    for (let n = fs.readSync(fd, buf); n > 0; n = fs.readSync(fd, buf))
      hash.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function readManifest(
  directory: string,
  expected?: string,
): { manifest: PipelineBatchManifest; manifestSha256: string } {
  const bytes = fs.readFileSync(path.join(directory, manifestFile));
  const manifestSha256 = createHash("sha256").update(bytes).digest("hex");
  if (expected !== undefined && manifestSha256 !== expected)
    throw new Error("Manifest digest mismatch: " + manifestFile);
  const manifest = PipelineBatchManifestSchema.parse(decodeJson(bytes, manifestFile));
  const { materials } = manifest;
  if (!materials || Object.keys(materials).length !== files.length)
    throw new Error("Incomplete material list: " + manifestFile);
  return { manifest, manifestSha256 };
}

export function verifyMaterials(directory: string, expected?: string) {
  const { manifest, manifestSha256 } = readManifest(directory, expected);
  const materials = manifest.materials!;
  for (const filename of files) {
    if (fileDigest(path.join(directory, filename)) !== materials[filename])
      throw new Error("Material digest mismatch: " + filename);
  }
  return { manifest, manifestSha256 };
}

export function* sourceFragments(
  r: Pick<PipelineResult, "snapshot" | "archiveById" | "matrix09Check">,
) {
  for (const record of r.snapshot.records) {
    yield buildLineage(record, r.archiveById.get(record.printId)!, r.matrix09Check?.slotMembers);
  }
}

function* rawRecords(r: Pick<PipelineResult, "snapshot">) {
  for (const rec of r.snapshot.records) {
    yield {
      printId: rec.printId,
      row: rec.row,
      crossLocationIssues: rec.crossLocationIssues,
      unknownKeys: rec.unknownKeys,
    };
  }
}

function writeMaterials(r: PipelineResult, dir: string): string {
  const contents: Iterable<unknown>[] = [
    rawRecords(r),
    r.archives,
    sourceFragments(r),
    r.reverseDependencies,
    [
      {
        issues: r.issues,
        decisions: r.decisions,
        applications: r.archives.flatMap((a) => a.decisionApplications),
      },
    ],
    [
      {
        identities: r.identities,
        scope: r.snapshot.scope,
        dictionaryDigest: r.dictionaryDigest,
        digests: r.snapshot.digests,
        catalog: r.catalog,
        matrix09Check: r.matrix09Check,
        verdicts: r.manifest.verdicts,
        gates: r.gates,
        canHandoff: r.canHandoff,
        verification: r.verification,
        restrictions: r.archives
          .filter((a) => a.dataAvailability !== "ready_for_authoring")
          .map((a) => ({ printId: a.printId, blockers: a.availabilityBlockers })),
        nextResponsibility: "spec_12_authoring_only",
      },
    ],
  ];
  const materials: Partial<Materials> = {};
  for (const [i, filename] of files.entries())
    materials[filename] = writeMaterial(path.join(dir, filename), contents[i]!);
  if (
    materials["04-source-fragments.jsonl"] !== r.verification.expectedFragmentsSha256 ||
    materials["05-reverse-dependencies.jsonl"] !== r.verification.expectedDependenciesSha256
  )
    throw new Error("Derived material changed after verification");
  return writeMaterial(path.join(dir, manifestFile), [{ ...r.manifest, materials }]);
}

/** The returned directory is staged data, never a published pointer. */
export function stageArtifacts(
  result: PipelineResult,
  base: string,
): { directory: string; manifestSha256: string } {
  assertIssued(result);
  const manifest = PipelineBatchManifestSchema.parse(result.manifest);
  if (result.batchIntegrity !== "valid" || !manifest.gates.every((g) => g.passed))
    throw new Error("Rejected candidate cannot be staged");
  const directory = artifactDirectory(
    base,
    manifest.batchId,
    manifest.purpose === "validation_only",
  );
  const parent = path.dirname(directory);
  fs.mkdirSync(parent, { recursive: true });
  const temp = fs.mkdtempSync(path.join(parent, ".pending-"));
  try {
    const manifestSha256 = writeMaterials(result, temp);
    verifyMaterials(temp, manifestSha256);
    try {
      // rename never replaces an existing non-empty directory.
      fs.renameSync(temp, directory);
    } catch (e) {
      if (!fs.existsSync(directory)) throw e;
      verifyMaterials(directory, manifestSha256);
    }
    return { directory, manifestSha256 };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
export function writeBatchArtifacts(result: PipelineResult, base: string): string {
  return stageArtifacts(result, base).directory;
}

function decodeJson(bytes: Uint8Array, name: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw Error("Invalid JSON: " + name);
  }
}

// Verify the actual bytes consumed. A check followed by a second open is
// not enough when a path can be replaced between reads.
function readJson<T>(dir: string, name: MaterialName, materials: Materials): T {
  const bytes = fs.readFileSync(path.join(dir, name));
  if (createHash("sha256").update(bytes).digest("hex") !== materials[name])
    throw Error("Material digest mismatch: " + name);
  return decodeJson(bytes, name) as T;
}

function readLines<T>(dir: string, name: MaterialName, materials: Materials): T[] {
  const hash = createHash("sha256");
  const rows: T[] = [];
  const fd = fs.openSync(path.join(dir, name), "r");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunk = Buffer.allocUnsafe(512 * 1024);
  let rest = "";
  try {
    for (let n = fs.readSync(fd, chunk); n > 0; n = fs.readSync(fd, chunk)) {
      hash.update(chunk.subarray(0, n));
      const parts = (rest + decoder.decode(chunk.subarray(0, n), { stream: true })).split("\n");
      rest = parts.pop()!;
      for (const line of parts) rows.push(JSON.parse(line) as T);
    }
    if (rest + decoder.decode()) throw new Error("Incomplete JSONL record: " + name);
  } catch (cause) {
    throw Error("Invalid JSONL: " + name, { cause });
  } finally {
    fs.closeSync(fd);
  }
  if (hash.digest("hex") !== materials[name]) throw Error("Material digest mismatch: " + name);
  return rows;
}

type ConfirmedReport = Pick<
  PipelineResult,
  "identities" | "verification" | "catalog" | "matrix09Check" | "dictionaryDigest"
> & {
  scope: PipelineResult["snapshot"]["scope"];
  digests: PipelineResult["snapshot"]["digests"];
  canHandoff: boolean;
  nextResponsibility: string;
  gates: PipelineResult["gates"];
  verdicts: PipelineBatchManifest["verdicts"];
  restrictions: unknown;
};

function assertConfirmedReport(
  manifest: PipelineBatchManifest,
  report: ConfirmedReport,
  snapshot: PipelineResult["snapshot"],
  archives: readonly NormalizedPrintArchive[],
) {
  const { candidateArchiveSha256: _archiveHash, ...sourceDigests } = manifest.digests;
  const { attemptId, executionPlanId, sourceSnapshotId, targetMaterialId } = manifest;
  if (
    report.canHandoff !== true ||
    report.nextResponsibility !== "spec_12_authoring_only" ||
    !isDeepStrictEqual(report.identities, {
      attemptId,
      executionPlanId,
      sourceSnapshotId,
      targetMaterialId,
      confirmedBatchId: null,
    }) ||
    !isDeepStrictEqual(report.digests, snapshot.digests) ||
    !isDeepStrictEqual(sourceDigests, snapshot.digests) ||
    !isDeepStrictEqual(report.gates, manifest.gates) ||
    !isDeepStrictEqual(report.verdicts, manifest.verdicts) ||
    !isDeepStrictEqual(
      report.restrictions,
      archives
        .filter((a) => a.dataAvailability !== "ready_for_authoring")
        .map((a) => ({ printId: a.printId, blockers: a.availabilityBlockers })),
    ) ||
    manifest.verdicts.readyForAuthoringPrints !==
      archives.filter((a) => a.dataAvailability === "ready_for_authoring").length ||
    manifest.verdicts.reviewOrRejectOnlyPrints !==
      archives.filter((a) => a.dataAvailability === "review_or_reject_only").length ||
    manifest.verdicts.withdrawnPrints !==
      (report.verification.changeSet?.withdrawnPrintIds.length ?? 0)
  )
    throw Error("Inconsistent report: " + files[5]);
}

export function readConfirmedMaterials(
  base: string,
  materialId: string,
  manifestSha256: string,
  confirmedId: string,
): PipelineResult {
  const dir = artifactDirectory(base, materialId);
  const { manifest } = readManifest(dir, manifestSha256);
  const materials = manifest.materials!;
  if (fileDigest(path.join(dir, files[2])) !== materials[files[2]])
    throw Error("Material digest mismatch: " + files[2]);
  if (
    manifest.batchId !== materialId ||
    manifest.purpose !== "formal" ||
    manifest.verdicts.batchIntegrity !== "valid"
  )
    throw new Error("Not an approved source batch");
  const report = readJson<ConfirmedReport>(dir, files[5], materials);
  // JSON has no dictionary prototype. Restore the lookup semantics used by the
  // matrix builder so inherited keys cannot become accidental member matches.
  if (report.matrix09Check) {
    Object.setPrototypeOf(report.matrix09Check.slotMembers, null);
    Object.setPrototypeOf(report.matrix09Check.slotsByMember, null);
  }
  const raw = readLines<{ row: RawCardRow }>(dir, files[0], materials);
  const snapshot = freezeSourceSnapshot(
    raw.map((r) => r.row),
    report.scope,
  );
  const archives = readLines<NormalizedPrintArchive>(dir, files[1], materials);
  const reverseDependencies = readLines<ReverseDependencyEdge>(dir, files[3], materials);
  const { decisions, issues, applications } = readJson<
    Pick<PipelineResult, "issues" | "decisions"> & { applications: unknown }
  >(dir, files[4], materials);
  if (
    !isDeepStrictEqual(
      applications,
      archives.flatMap((a) => a.decisionApplications),
    )
  )
    throw Error("Inconsistent decision applications: " + files[4]);
  if (digestRows(rawRecords({ snapshot })) !== materials[files[0]])
    throw Error("Inconsistent raw members: " + files[0]);
  assertConfirmedReport(manifest, report, snapshot, archives);
  const archiveHash = manifest.digests.candidateArchiveSha256;
  if (
    snapshot.batchBlockingErrors.length ||
    manifest.sourceSnapshotId !== snapshot.sourceSnapshotId ||
    archives.length !== snapshot.records.length ||
    archives.some((a, i) => a.printId !== snapshot.records[i]?.printId) ||
    archiveDigest(archives) !== archiveHash ||
    manifest.materials?.["04-source-fragments.jsonl"] !==
      report.verification.expectedFragmentsSha256 ||
    digestRows(reverseDependencies) !== report.verification.expectedDependenciesSha256
  )
    throw new Error("Inconsistent confirmed batch evidence");
  return recordVerifiedRead(
    {
      snapshot,
      archives,
      reverseDependencies,
      issues,
      decisions,
      manifest,
      identities: { ...report.identities, confirmedBatchId: confirmedId },
      purpose: "formal",
      dictionaryDigest: report.dictionaryDigest,
      verification: report.verification,
      archiveById: new Map(archives.map((a) => [a.printId, a])),
      catalog: report.catalog,
      matrix09Check: report.matrix09Check,
      batchIntegrity: "valid",
      gates: manifest.gates,
      canHandoff: true,
    },
    manifestSha256,
  );
}
