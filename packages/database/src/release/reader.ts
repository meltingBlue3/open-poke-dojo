import { sql } from "drizzle-orm";
import type { DojoDatabase } from "../client.js";
import type { Registry, Channel, ReleaseTx } from "./authority.js";
import type { ReleaseScope } from "./tables.js";
import { effective, within } from "./channels.js";
import type { Store } from "./events.js";

export interface SelectionPin extends Registry, Channel {
  activationId: string;
  epoch: number;
  decisionDigest: string;
  candidateDigest: string;
  executionDigest: string;
}
interface VersionRow extends Record<string, unknown> {
  activation_id: string;
  epoch: number;
  decision_digest: string;
  candidate_digest: string;
  execution_digest: string;
  evidence_digest: string;
  authority: string;
  descriptor: string;
  execution: string;
  decision: string;
  scope: ReleaseScope;
  activation_time: string;
  checked_at: string;
}

async function read(
  db: Store,
  key: Registry & Channel,
  pin?: SelectionPin,
  catalogRevision?: number,
) {
  const { registryId, realm, region, language, format, mode } = key;
  if (pin && (pin.registryId !== registryId || pin.realm !== realm)) return;
  const selector = pin
    ? sql`activation_id=${pin.activationId} and epoch=${pin.epoch}
    and decision_digest=${pin.decisionDigest} and candidate_digest=${pin.candidateDigest}
    and execution_digest=${pin.executionDigest}`
    : catalogRevision !== undefined
      ? sql`epoch=${catalogRevision}`
      : sql`is_active`;
  const { rows } = await db.execute<VersionRow>(sql`
    select *, to_char(activated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as activation_time,
      to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as checked_at
    from content_runtime_versions where registry_id=${registryId} and realm=${realm}
      and region=${region} and language=${language} and format=${format} and mode=${mode}
      and ${selector} limit 2`);
  if (!rows.length) return;
  const row = rows[0]!;
  if (rows.length !== 1 || !within(row.scope, key)) throw Error("RELEASE_INTEGRITY");
  if (!pin && catalogRevision === undefined && !effective(row.scope, row.checked_at))
    throw Error("OUTSIDE_EFFECTIVE_INTERVAL");
  return {
    pin: {
      registryId,
      realm,
      region,
      language,
      format,
      mode,
      epoch: row.epoch,
      activationId: row.activation_id,
      decisionDigest: row.decision_digest,
      candidateDigest: row.candidate_digest,
      executionDigest: row.execution_digest,
    },
    activatedAt: row.activation_time,
    checkedAt: row.checked_at,
    descriptor: row.descriptor,
    execution: row.execution,
    decision: row.decision,
    authority: row.authority,
    evidenceDigest: row.evidence_digest,
  };
}
export type RuntimeVersion = NonNullable<Awaited<ReturnType<typeof read>>>;

export function releaseReader({ db }: DojoDatabase, registry: Registry) {
  const { realm, registryId } = registry;
  return {
    active: (channel: Channel) => read(db, { ...channel, realm, registryId }),
    // Recover the origin of a share. Never used for match selection or recovery.
    catalog: (channel: Channel, revision: number) =>
      read(db, { ...channel, realm, registryId }, undefined, revision),
    history: (pin: SelectionPin) => read(db, { ...pin, realm, registryId }, pin),
  };
}

// Recheck inside the caller's transaction. A successful read outside this
// transaction never authorizes a later write. No implicit change of epoch.
export async function lockSelection(
  tx: ReleaseTx,
  expected: SelectionPin,
  lockParticipants?: () => Promise<void>,
) {
  const p = { ...expected };
  const { rows } = await tx.execute(sql`select opd_lock_selection(
    ${p.registryId},${p.realm},${p.decisionDigest},${p.region},${p.language},${p.format},
    ${p.mode},${p.epoch},${p.activationId}) as held`);
  if (rows[0]?.held !== true) throw Error("SELECTION_STALE");
  // Sample the database clock after the last potentially blocking prerequisite.
  await lockParticipants?.();
  const current = await read(tx, p);
  if (
    !current ||
    current.pin.candidateDigest !== p.candidateDigest ||
    current.pin.executionDigest !== p.executionDigest ||
    current.pin.decisionDigest !== p.decisionDigest ||
    current.pin.epoch !== p.epoch ||
    current.pin.activationId !== p.activationId
  )
    throw Error("SELECTION_STALE");
  return current.checkedAt;
}
