import { sql } from "drizzle-orm";
import type { DojoDatabase } from "../client.js";
import type { Registry, ReleaseTx } from "./authority.js";
import { releaseReader } from "./reader.js";

type Reviewer = { role: string; asOf: string };
type Release = {
  evidenceDigest: string;
  archiveDigest: string;
  decisionDigest: string | null;
  action: "approve" | "reject" | null;
  authorized: boolean | null;
  activeEvent: string | null;
  activeEpoch: number | null;
};
type Reservation = {
  reservationRef: string;
  decisionDigest: string;
  activationId: string;
  epoch: number;
};
type BoundReference = {
  matchId: string;
  candidateDigest: string;
  decisionDigest: string;
  executionDigest: string;
  activationId: string;
  epoch: number;
  bindingDigest: string;
  admittedAt: string;
  status: "active" | "paused_unresolved" | "ended" | null;
  awaitingChoice: boolean | null;
  resultStored: boolean;
  linksValid: boolean;
};

// Keep one read snapshot even when a reservation becomes a match or a
// revocation commits between the reference queries. No locks or lease claims.
async function inspect<T>(
  database: DojoDatabase,
  registry: Registry,
  operation: "impact" | "explain-match",
  read: (tx: ReleaseTx) => Promise<T>,
) {
  if (registry.realm !== "rehearsal" || database.driver !== "pg") throw Error("AUDIT_FORBIDDEN");
  return database.db.transaction(async (tx) => {
    await tx.execute(sql`set transaction isolation level repeatable read, read only`);
    await tx.execute(sql`set local search_path = pg_catalog, public, pg_temp`);
    // Check every view needed by the operation before looking up the selector.
    const required =
      operation === "impact"
        ? sql`has_table_privilege('public.content_audit_reservations','select')`
        : sql`has_table_privilege('public.content_runtime_versions','select')
        and has_table_privilege('public.content_audit_uses','select')`;
    const { rows } = await tx.execute<Reviewer>(sql`select current_user as role,
      to_char(transaction_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "asOf"
      where current_user=session_user
        and has_table_privilege('public.content_audit_releases','select')
        and has_table_privilege('public.content_audit_matches','select')
        and ${required}
        and not has_any_column_privilege('public.matches','select')
        and not has_any_column_privilege('public.match_start_requests','select')
        and not has_any_column_privilege('public.match_content_bindings','select')
        and not has_any_column_privilege('public.match_presentation_events','select')
        and not has_any_column_privilege('public.match_rule_events','select')
        and not has_any_column_privilege('public.match_commands','select')
        and not has_any_column_privilege('public.match_results','select')
        and not has_any_column_privilege('public.decks','select')
        and not has_any_column_privilege('public.content_evidence','select')
        and not has_any_column_privilege('public.content_release_events','select')
        and not has_any_column_privilege('public.content_release_events','insert')
        and not has_any_column_privilege('public.content_channels','update')`);
    if (!rows[0]) throw Error("AUDIT_FORBIDDEN");
    return {
      registryId: registry.registryId,
      realm: registry.realm,
      ...rows[0],
      ...(await read(tx)),
    };
  });
}

const matchFields = sql`match_id as "matchId",candidate_digest as "candidateDigest",
  decision_digest as "decisionDigest",activation_id as "activationId",epoch,
  execution_digest as "executionDigest",binding_digest as "bindingDigest",admitted_at as "admittedAt",
  status,awaiting_choice as "awaitingChoice",result_stored as "resultStored",links_valid as "linksValid"`;

export function readCandidateImpact(
  database: DojoDatabase,
  registry: Registry,
  candidateDigest: string,
) {
  return inspect(database, registry, "impact", async (tx) => {
    const where = sql`registry_id=${registry.registryId} and candidate_digest=${candidateDigest}`;
    const candidates = await tx.execute<{ descriptor: string }>(sql`select descriptor
      from content_audit_releases where ${where} limit 1`);
    const candidate = candidates.rows[0];
    if (!candidate) throw Error("AUDIT_NOT_FOUND");
    // A later revision references its predecessor even without a live match.
    const successors = await tx.execute<{ candidateDigest: string; revision: string }>(sql`
      select distinct candidate_digest as "candidateDigest",revision from content_audit_releases
      where registry_id=${registry.registryId} and predecessor_digest=${candidateDigest}
      order by candidate_digest`);
    const releases = await tx.execute<Release>(sql`select evidence_digest as "evidenceDigest",
      archive_digest as "archiveDigest", decision_digest as "decisionDigest", action,authorized,
      active_event as "activeEvent",active_epoch as "activeEpoch"
      from content_audit_releases where ${where} order by evidence_digest,decision_digest`);
    const reservations =
      await tx.execute<Reservation>(sql`select reservation_ref as "reservationRef",
      decision_digest as "decisionDigest",activation_id as "activationId",epoch
      from content_audit_reservations where ${where} order by reservation_ref`);
    const matches =
      await tx.execute<BoundReference>(sql`select ${matchFields} from content_audit_matches
      where ${where} order by match_id`);
    return {
      descriptor: candidate.descriptor,
      successors: successors.rows,
      releases: releases.rows,
      reservations: reservations.rows,
      matches: matches.rows,
    };
  });
}

type PublicUse = {
  turn: number;
  kind: "trainerUsed" | "attack";
  printId: number | null;
  attack: string | null;
};
export function readMatchTrace(database: DojoDatabase, registry: Registry, matchId: string) {
  return inspect(database, registry, "explain-match", async (tx) => {
    const where = sql`registry_id=${registry.registryId} and match_id=${matchId}`;
    const matches = await tx.execute<BoundReference>(
      sql`select ${matchFields} from content_audit_matches where ${where}`,
    );
    const binding = matches.rows[0];
    if (!binding) throw Error("AUDIT_NOT_FOUND");
    if (
      !binding.linksValid ||
      binding.awaitingChoice === null ||
      binding.resultStored !== (binding.status === "ended")
    )
      throw Error("AUDIT_INTEGRITY");

    const { activationId, epoch, candidateDigest, decisionDigest, executionDigest } = binding;
    const version = await releaseReader({ db: tx }, registry).history({
      ...registry,
      region: "CN",
      language: "zh-CN",
      format: "standard",
      mode: "solo_mirror",
      activationId,
      epoch,
      candidateDigest,
      decisionDigest,
      executionDigest,
    });
    if (!version) throw Error("AUDIT_INTEGRITY");
    const releases = await tx.execute<{ archiveDigest: string; authorized: boolean }>(sql`
      select archive_digest as "archiveDigest",authorized from content_audit_releases
      where registry_id=${registry.registryId} and candidate_digest=${candidateDigest}
        and decision_digest=${decisionDigest} and evidence_digest=${version.evidenceDigest}
        and action='approve' and authorized is not null`);
    const release = releases.rows[0];
    if (releases.rows.length !== 1 || !release) throw Error("AUDIT_INTEGRITY");

    const uses = await tx.execute<PublicUse>(sql`select turn,kind,print_id as "printId",attack
      from content_audit_uses where ${where} order by ordinal`);
    return { binding, version, ...release, uses: uses.rows };
  });
}
