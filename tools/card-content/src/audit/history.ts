import {
  CandidateSchema,
  digestContent,
  parseRelease,
  parseRuntimeRelease,
  readContentJson,
  type Candidate,
} from "@open-poke-dojo/cards";
import {
  canActivate,
  readCandidateImpact,
  readMatchTrace,
  type DojoDatabase,
  type Registry,
} from "@open-poke-dojo/database";
import { sha256 } from "../hash.js";
import { recoverArchive, type ReleasePaths } from "../release/archive.js";
import { traceCatalog } from "./compare.js";

function retainedVersions({ identity, source, build, compatibility, scope }: Candidate["body"]) {
  const { packageSeries, revision, predecessorDigest, predecessorRevision } = identity;
  return {
    packageSeries,
    revision,
    predecessorDigest,
    predecessorRevision,
    source,
    build,
    compatibility,
    scope,
  };
}

export async function impact(database: DojoDatabase, registry: Registry, candidateDigest: string) {
  const { descriptor, successors, releases, reservations, matches, ...snapshot } =
    await readCandidateImpact(database, registry, candidateDigest);
  const { candidateDigest: recorded, body } = CandidateSchema.parse(
    readContentJson(Buffer.from(descriptor)),
  );
  if (
    body.source.kind !== "confirmed" ||
    body.identity.purpose !== "formal" ||
    recorded !== candidateDigest ||
    digestContent("candidate", body, sha256) !== candidateDigest
  )
    throw Error("AUDIT_INTEGRITY");
  const archives = new Map<string, string>();
  const decisions = [];
  for (const {
    evidenceDigest,
    archiveDigest,
    decisionDigest,
    action,
    authorized,
    activeEvent,
    activeEpoch,
  } of releases) {
    archives.set(evidenceDigest, archiveDigest);
    if (decisionDigest)
      decisions.push({
        decisionDigest,
        evidenceDigest,
        action,
        authorized,
        activeEvent,
        activeEpoch,
      });
  }
  // There is no durable delivery acknowledgement or expiry policy. A result
  // row proves persistence only. A scan never authorizes physical deletion.
  const blockers = ["archive", "program_versions", "retention_unspecified"];
  if (successors.length) blockers.push("successor_candidate");
  if (decisions.some((d) => d.activeEpoch !== null)) blockers.push("active_approval");
  if (decisions.some((d) => d.authorized && d.activeEpoch === null))
    blockers.push("retained_approval");
  if (reservations.length) blockers.push("pending_start");
  if (matches.length) blockers.push("history");
  if (matches.some((m) => m.status === "active")) blockers.push("active_match");
  if (matches.some((m) => m.status === "paused_unresolved")) blockers.push("paused_match");
  if (matches.some((m) => m.awaitingChoice)) blockers.push("unanswered_choice");
  if (matches.some((m) => m.resultStored || m.status === "ended"))
    blockers.push("result_delivery_unconfirmed");
  if (
    matches.some(
      (m) =>
        !m.linksValid || m.awaitingChoice === null || m.resultStored !== (m.status === "ended"),
    )
  )
    blockers.push("inconsistent_reference");
  return {
    schemaVersion: "impact.v1",
    ...snapshot,
    candidate: { candidateDigest, ...retainedVersions(body) },
    successors,
    archives: [...archives].map(([evidenceDigest, archiveDigest]) => ({
      evidenceDigest,
      archiveDigest,
    })),
    decisions,
    reservations,
    matches,
    cleanup: { allowed: false, blockers },
  };
}

export async function explainMatch(
  database: DojoDatabase,
  registry: Registry,
  matchId: string,
  paths: ReleasePaths,
) {
  const { binding, version, archiveDigest, authorized, uses, ...snapshot } = await readMatchTrace(
    database,
    registry,
    matchId,
  );
  const { candidateDigest, decisionDigest, admittedAt } = binding;
  const { evidenceDigest, activatedAt } = version;
  if (registry.realm !== paths.realm) throw Error("AUDIT_CONFIGURATION");
  let saved;
  try {
    saved = recoverArchive(paths, { candidateDigest, evidenceDigest });
  } catch {
    throw Error("AUDIT_ARCHIVE_UNAVAILABLE");
  }
  const { material, parsed, files, archive } = saved;
  const { scope } = parsed.candidate.body;
  try {
    parseRuntimeRelease(version, sha256);
    const approved = parseRelease(files, archive.evidence, Buffer.from(version.decision), sha256);
    if (
      material.archiveDigest !== archiveDigest ||
      material.descriptor !== version.descriptor ||
      material.execution !== version.execution ||
      approved.decisionDigest !== decisionDigest ||
      activatedAt > admittedAt ||
      !canActivate(scope, approved.decision.decidedAt, admittedAt)
    )
      throw Error("AUDIT_INTEGRITY");
  } catch {
    throw Error("AUDIT_INTEGRITY");
  }

  // The catalog always includes every adopted print. Actual uses can only
  // originate in the public replay projection, including after revocation.
  const index = traceCatalog(parsed);
  const slots = new Map([...index.values()].map((r) => [r.address.slotId, r]));
  const publicUses = uses.map(({ turn, kind, printId, attack }) => {
    const row =
      kind === "trainerUsed" && printId !== null
        ? index.get(printId)
        : kind === "attack" && attack !== null
          ? slots.get(attack)
          : undefined;
    if (
      !row ||
      !Number.isSafeInteger(turn) ||
      turn < 1 ||
      row.fields.behavior.category !== (kind === "trainerUsed" ? "trainer" : "pokemon")
    )
      throw Error("AUDIT_INTEGRITY");
    return { turn, kind, printId: row.address.printId, slotId: row.address.slotId };
  });
  return {
    schemaVersion: "explain-match.v1",
    ...snapshot,
    binding,
    release: {
      activatedAt,
      evidenceDigest,
      archiveDigest,
      authorized,
      receiptSha256: parsed.ledger.confirmation!.receiptSha256,
      ...retainedVersions(parsed.candidate.body),
    },
    mapping: "whole_catalog",
    catalog: [...index.values()].map((r) => r.address),
    publicUses,
  };
}
