import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PipelineBatchManifestSchema, type PipelineBatchManifest } from "@open-poke-dojo/cards";
import { buildLineage } from "./lineage.js";
import { assertIssued, archiveDigest, digestRows, recordVerifiedRead } from "./proof.js";
import { freezeSourceSnapshot, sha256Hex } from "./snapshot.js";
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

export function verifyMaterials(
  directory: string,
  expected?: string,
): { manifest: PipelineBatchManifest; manifestSha256: string } {
  const raw = fs.readFileSync(path.join(directory, manifestFile), "utf8");
  const manifestSha256 = sha256Hex(raw);
  if (expected !== undefined && manifestSha256 !== expected)
    throw new Error("Manifest digest mismatch");
  const manifest = PipelineBatchManifestSchema.parse(JSON.parse(raw));
  const { materials } = manifest;
  if (!materials || Object.keys(materials).length !== files.length)
    throw new Error("Incomplete material list");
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

function* rawRecords(r: PipelineResult) {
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

function readJson<T>(dir: string, name: MaterialName): T {
  return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as T;
}

function readLines<T>(dir: string, name: MaterialName): T[] {
  const rows: T[] = [];
  const fd = fs.openSync(path.join(dir, name), "r");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunk = Buffer.allocUnsafe(512 * 1024);
  let rest = "";
  try {
    for (let n = fs.readSync(fd, chunk); n > 0; n = fs.readSync(fd, chunk)) {
      const parts = (rest + decoder.decode(chunk.subarray(0, n), { stream: true })).split("\n");
      rest = parts.pop()!;
      for (const line of parts) rows.push(JSON.parse(line) as T);
    }
    if (rest + decoder.decode()) throw new Error("Incomplete JSONL record: " + name);
  } finally {
    fs.closeSync(fd);
  }
  return rows;
}

export function readConfirmedMaterials(
  base: string,
  materialId: string,
  manifestSha256: string,
  confirmedId: string,
): PipelineResult {
  const dir = artifactDirectory(base, materialId);
  const { manifest } = verifyMaterials(dir, manifestSha256);
  if (
    manifest.batchId !== materialId ||
    manifest.purpose !== "formal" ||
    manifest.verdicts.batchIntegrity !== "valid"
  )
    throw new Error("Not an approved source batch");
  const report = readJson<
    Pick<
      PipelineResult,
      "identities" | "verification" | "catalog" | "matrix09Check" | "dictionaryDigest"
    > & { scope: PipelineResult["snapshot"]["scope"] }
  >(dir, files[5]);
  // JSON has no dictionary prototype. Restore the lookup semantics used by the
  // matrix builder so inherited keys cannot become accidental member matches.
  if (report.matrix09Check) {
    Object.setPrototypeOf(report.matrix09Check.slotMembers, null);
    Object.setPrototypeOf(report.matrix09Check.slotsByMember, null);
  }
  const raw = readLines<{ row: RawCardRow }>(dir, files[0]);
  const snapshot = freezeSourceSnapshot(
    raw.map((r) => r.row),
    report.scope,
  );
  const archives = readLines<NormalizedPrintArchive>(dir, files[1]);
  const reverseDependencies = readLines<ReverseDependencyEdge>(dir, files[3]);
  const { decisions, issues } = readJson<Pick<PipelineResult, "issues" | "decisions">>(
    dir,
    files[4],
  );
  if (
    snapshot.batchBlockingErrors.length ||
    manifest.sourceSnapshotId !== snapshot.sourceSnapshotId ||
    archives.length !== snapshot.records.length ||
    archiveDigest(archives) !== manifest.digests.candidateArchiveSha256 ||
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
