import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join, isAbsolute, relative, sep } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";
import {
  parseCandidate,
  candidatePaths,
  parseEvidence,
  type Scope,
  type CandidateFiles,
} from "@open-poke-dojo/cards";
import {
  recheckEvidence,
  requireCurrentReview,
  type EvidencePin,
} from "@open-poke-dojo/rule-audit";
import type { RegisteredMaterial, Realm } from "@open-poke-dojo/database";
import { confirmedRecords } from "../source.js";
import { readCandidate, writeCandidate, publishDirectory, readDocument } from "../files.js";
import { readEvidence, writeEvidence } from "../evidence.js";
import { sha256 } from "../hash.js";

export interface ReleasePaths {
  realm: Realm;
  archive: string;
  store: string;
  inbox?: string;
}

function directory(path: string) {
  try {
    if (!lstatSync(path).isDirectory()) throw Error("ARCHIVE_DIRECTORY");
    return realpathSync(path);
  } catch (error) {
    if (error instanceof Error && "code" in error) throw Error("ARCHIVE_UNAVAILABLE");
    throw error;
  }
}
function roots({ archive, store, inbox }: ReleasePaths) {
  const paths = [directory(archive), directory(store), ...(inbox ? [directory(inbox)] : [])];
  for (const [i, a] of paths.entries())
    for (const [j, b] of paths.entries()) {
      const part = relative(a, b);
      if (i !== j && !isAbsolute(part) && part !== ".." && !part.startsWith(".." + sep))
        throw Error("OVERLAPPING_RELEASE_DIRECTORIES");
    }
}
function locations({ archive }: ReleasePaths, { candidateDigest, evidenceDigest }: EvidencePin) {
  if (![candidateDigest, evidenceDigest].every((x) => /^[a-f0-9]{64}$/u.test(x)))
    throw Error("ARCHIVE_LOCATOR");
  const parent = join(archive, candidateDigest);
  if (existsSync(parent)) directory(parent);
  return join(parent, evidenceDigest);
}

function inspect(paths: ReleasePaths, pin: EvidencePin, dir: string, reports: string) {
  const files = readCandidate(dir);
  const parsed = parseCandidate(files, sha256);
  const { header, ledger } = parsed;
  if (header.purpose !== "formal" || ledger.origin.kind !== "confirmed")
    throw Error("FORMAL_SOURCE_REQUIRED");
  const source = confirmedRecords(
    {
      kind: "confirmed",
      store: paths.store,
      confirmedBatchId: ledger.origin.sourceBatchId,
      expectedManifestSha256: ledger.origin.manifestSha256,
    },
    ledger.records.map((r) => r.source.printId),
  );
  requireCurrentReview(parsed, source);
  let archive;
  try {
    archive = readEvidence(reports, files);
  } catch {
    throw Error("EVIDENCE_INVALID");
  }
  const checked = parseEvidence(files, archive.evidence, sha256);
  if (
    checked.candidateDigest !== pin.candidateDigest ||
    checked.evidenceDigest !== pin.evidenceDigest
  )
    throw Error("EVIDENCE_PIN_MISMATCH");
  // No production verification profile has passed service and recovery review.
  if (paths.realm !== "rehearsal" || checked.report.verifierVersion !== "isolated.starter.v1")
    throw Error("UNAPPROVED_VERIFIER");
  return { files, parsed, archive, checked, source };
}

export function revalidate({ files, archive, source, checked }: ReturnType<typeof inspect>) {
  const { allPassed, coverage } = recheckEvidence(files, archive, checked, source);
  if (
    !allPassed ||
    coverage.verifiedSlots !== coverage.requiredSlots ||
    coverage.verifiedRestrictions !== coverage.restrictedRelations
  )
    throw Error("VERIFICATION_BLOCKED");
}

export function recoverArchive(paths: ReleasePaths, pin: EvidencePin) {
  roots(paths);
  const location = directory(locations(paths, pin));
  if (!equal(readdirSync(location).sort(), ["candidate", "evidence"]))
    throw Error("ARCHIVE_LAYOUT");
  const reports = join(location, "evidence");
  const verified = inspect(paths, pin, join(location, "candidate"), reports);
  const { files, parsed, archive, checked } = verified;
  const { identity, build, scope, source } = parsed.candidate.body;
  const document = (key: keyof CandidateFiles) => Buffer.from(files[key]).toString("utf8");
  const material: RegisteredMaterial = {
    candidateDigest: checked.candidateDigest,
    evidenceDigest: checked.evidenceDigest,
    series: identity.packageSeries,
    revision: identity.revision,
    predecessorDigest: identity.predecessorDigest,
    predecessorRevision: identity.predecessorRevision,
    scope,
    sourceBatchId: parsed.header.sourceBatchId,
    executionDigest: build.executionDigest,
    planDigest: build.planDigest,
    ledgerDigest: source.ledgerDigest,
    descriptor: document("candidate.json"),
    execution: document("execution/content.json"),
    plan: document("execution/plan.json"),
    evidence: Buffer.from(archive.evidence).toString("utf8"),
    archiveDigest: sha256(readDocument(join(reports, "files.json"))),
  };
  return { ...verified, material };
}

export function sealArchive(paths: ReleasePaths, pin: EvidencePin & { scope: Scope }) {
  if (!paths.inbox) throw Error("INBOX_REQUIRED");
  roots(paths);
  const location = locations(paths, pin);
  const input = inspect(
    paths,
    pin,
    join(paths.inbox, pin.candidateDigest),
    join(paths.inbox, pin.evidenceDigest),
  );
  if (!equal(input.parsed.candidate.body.scope, pin.scope)) throw Error("SCOPE_MISMATCH");
  revalidate(input);
  if (!existsSync(location)) {
    try {
      publishDirectory(location, (dir) => {
        writeCandidate(join(dir, "candidate"), input.files);
        writeEvidence(join(dir, "evidence"), input.files, input.archive);
      });
    } catch (e) {
      if (!existsSync(location)) throw e; // A concurrent writer must still pass readback.
    }
  }
  const saved = recoverArchive(paths, pin);
  if (
    candidatePaths.some((k) => !Buffer.from(input.files[k]).equals(saved.files[k])) ||
    !Buffer.from(input.archive.evidence).equals(saved.archive.evidence)
  )
    throw Error("ARCHIVE_CONFLICT");
  return saved.material;
}
