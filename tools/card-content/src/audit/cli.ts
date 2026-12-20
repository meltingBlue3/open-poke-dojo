import { join } from "node:path";
import { parseArgs } from "node:util";
import { canonicalBytes } from "@open-poke-dojo/cards";
import { createDatabase } from "@open-poke-dojo/database";
import { z } from "zod";
import { explainMatch, impact } from "./history.js";
import { publishDirectory, readDocument, separateOutput, writeDocument } from "../files.js";
import { sha256 } from "../hash.js";
import { compareCandidates, pinnedCandidate } from "./compare.js";

function writeReport(out: string, file: string, report: unknown) {
  return publishDirectory(out, (dir) => {
    const bytes = canonicalBytes(report);
    writeDocument(dir, file, bytes);
    if (!readDocument(join(dir, file)).equals(bytes)) throw Error("REPORT_WRITE_FAILED");
    return sha256(bytes);
  });
}

function reservedDirectories() {
  return [
    process.env.OPD_REHEARSAL_ARCHIVE,
    process.env.OPD_REHEARSAL_SOURCE_STORE,
    process.env.OPD_REHEARSAL_INBOX,
  ];
}

function compare(args: string[]) {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      "from-dir": string,
      "from-digest": string,
      "to-dir": string,
      "to-digest": string,
      out: string,
    },
  });
  const { "from-dir": from, "from-digest": first, "to-dir": to, "to-digest": second, out } = values;
  if (tokens.length !== 5 || !from || !first || !to || !second || !out?.trim())
    throw Error("INVALID_AUDIT_REQUEST");
  const target = separateOutput(out, [from, to], reservedDirectories());
  const report = compareCandidates(pinnedCandidate(from, first), pinnedCandidate(to, second));
  return writeReport(target, "comparison.json", report);
}

const uuid = z
  .string()
  .uuid()
  .refine((x) => x === x.toLowerCase());
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
async function history(operation: "impact" | "explain-match", args: string[]) {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      "registry-id": string,
      realm: string,
      "candidate-digest": string,
      "match-id": string,
      out: string,
    },
  });
  const {
    "registry-id": registryId,
    realm,
    "candidate-digest": candidateDigest,
    "match-id": matchId,
    out,
  } = values;
  const selector = operation === "impact" ? candidateDigest : matchId;
  if (
    tokens.length !== 4 ||
    !registryId ||
    !uuid.safeParse(registryId).success ||
    realm !== "rehearsal" ||
    !selector ||
    !(operation === "impact" ? digest : uuid).safeParse(selector).success ||
    !out?.trim()
  )
    throw Error("INVALID_AUDIT_REQUEST");
  const {
    OPD_REHEARSAL_AUDIT_DATABASE_URL: connectionString,
    OPD_REHEARSAL_ARCHIVE: archive,
    OPD_REHEARSAL_SOURCE_STORE: store,
  } = process.env;
  if (!connectionString || !/^postgres(?:ql)?:\/\//u.test(connectionString))
    throw Error("AUDIT_CONFIGURATION");
  const target = separateOutput(out, [], reservedDirectories());
  const database = await createDatabase({ connectionString });
  try {
    const registry = { registryId, realm } as const;
    if (operation === "impact")
      return writeReport(target, "impact.json", await impact(database, registry, selector));
    if (!archive?.trim() || !store?.trim()) throw Error("AUDIT_CONFIGURATION");
    const report = await explainMatch(database, registry, selector, { realm, archive, store });
    return writeReport(target, "explain-match.json", report);
  } finally {
    await database.close();
  }
}

// A report contains restricted identifiers. Never forward paths, document
// fragments or underlying database errors to logs.
export async function runAudit(operation: "compare" | "impact" | "explain-match", args: string[]) {
  try {
    const offline = operation === "compare";
    const reportSha256 = offline ? compare(args) : await history(operation, args);
    return {
      schemaVersion: 1,
      operation,
      reportSha256,
      authorization: offline ? "not_checked" : "read_only",
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [
        "CANDIDATE_PIN_MISMATCH",
        "INVALID_AUDIT_REQUEST",
        "REPORT_WRITE_FAILED",
        "AUDIT_CONFIGURATION",
        "AUDIT_FORBIDDEN",
        "AUDIT_NOT_FOUND",
        "AUDIT_INTEGRITY",
        "AUDIT_ARCHIVE_UNAVAILABLE",
      ].includes(error.message)
    )
      throw error;
    throw Error("AUDIT_FAILED");
  }
}
