import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  canonicalBytes,
  parseEvidence,
  readContentJson,
  contentLimits,
  type CandidateFiles,
} from "@open-poke-dojo/cards";
import { evidenceCoverage, type EvidenceFiles, type PairInput } from "@open-poke-dojo/rule-audit";
import { z } from "zod";
import { sha256 } from "./hash.js";
import { readDocument, publishDirectory, writeDocument } from "./files.js";

function directory(location: string, expected: string[]) {
  if (
    !lstatSync(location).isDirectory() ||
    JSON.stringify(readdirSync(location).sort()) !== JSON.stringify(expected.sort())
  )
    throw Error("Unexpected evidence directory");
}
function listing(files: CandidateFiles, archive: EvidenceFiles) {
  const row = (path: string, data: Uint8Array) => ({
    path,
    bytes: data.byteLength,
    fileSha256: sha256(data),
  });
  return canonicalBytes({
    schemaVersion: "evidence-files.v1",
    coverage: evidenceCoverage(files, archive.evidence),
    files: [
      row("evidence.json", archive.evidence),
      ...[...archive.attachments.keys()]
        .sort()
        .map((key) => row("attachments/" + key + ".json", archive.attachments.get(key)!)),
    ],
  });
}
export function readEvidence(dir: string, files: CandidateFiles): EvidenceFiles {
  directory(dir, ["attachments", "evidence.json", "files.json"]);
  const evidence = readDocument(join(dir, "evidence.json"));
  const { report } = parseEvidence(files, evidence, sha256);
  const keys = new Set<string>();
  for (const r of report.results) {
    if (r.inputSha256) keys.add(r.inputSha256);
    if (r.actualSha256) keys.add(r.actualSha256);
  }
  const location = join(dir, "attachments");
  directory(
    location,
    Array.from(keys, (key) => key + ".json"),
  );
  const attachments = new Map<string, Uint8Array>();
  let total = 0;
  for (const key of keys) {
    const bytes = readDocument(join(location, key + ".json"));
    total += bytes.byteLength;
    if (total > contentLimits.bytes) throw Error("RESOURCE_LIMIT");
    if (sha256(bytes) !== key) throw Error("Altered evidence attachment");
    attachments.set(key, bytes);
  }
  const archive = { evidence, attachments };
  if (!readDocument(join(dir, "files.json")).equals(listing(files, archive)))
    throw Error("Evidence file list mismatch");
  return archive;
}
export function writeEvidence(out: string, files: CandidateFiles, archive: EvidenceFiles) {
  publishDirectory(out, (dir) => {
    writeDocument(dir, "evidence.json", archive.evidence);
    mkdirSync(join(dir, "attachments"), { mode: 0o700 });
    for (const [key, value] of archive.attachments) {
      if (sha256(value) !== key) throw Error("Invalid attachment digest");
      writeDocument(dir, "attachments/" + key + ".json", value);
    }
    writeDocument(dir, "files.json", listing(files, archive));
    const saved = readEvidence(dir, files);
    if (!Buffer.from(saved.evidence).equals(archive.evidence))
      throw Error("Evidence readback mismatch");
  });
}

const integer = z.number().safe().int();
const roster = z.strictObject({
  catalogNamespace: z.string().min(1),
  cards: z.array(z.strictObject({ printId: integer, count: integer })).max(60),
});
const request = z.strictObject({
  context: z.strictObject({
    region: z.string(),
    language: z.string(),
    mode: z.string(),
    format: z.enum(["standard", "expanded"]),
    at: z.string(),
  }),
  A: roster,
  B: roster,
});
export function readPair(file: string): PairInput {
  try {
    return request.parse(readContentJson(readDocument(file), "authoring"));
  } catch {
    throw Error("Invalid pair input");
  }
}
export function writePair(out: string, report: unknown) {
  publishDirectory(out, (dir) => {
    const bytes = canonicalBytes(report);
    writeDocument(dir, "assessment.json", bytes);
    if (!readDocument(join(dir, "assessment.json")).equals(bytes))
      throw Error("Assessment readback mismatch");
  });
}
