import { createHash } from "node:crypto";
import { parseRuntimeRelease } from "@open-poke-dojo/cards";
import {
  releaseReader,
  type Channel,
  type DojoDatabase,
  type Registry,
  type RuntimeVersion,
  type SelectionPin,
} from "@open-poke-dojo/database";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
type Reason =
  | "NO_APPROVED_CONTENT"
  | "HISTORY_UNAVAILABLE"
  | "REGISTRY_UNAVAILABLE"
  | "CONTENT_INCOMPATIBLE"
  | "RELEASE_INTEGRITY"
  | "OUTSIDE_EFFECTIVE_INTERVAL";
const unavailable = (code: Reason) => ({ status: "unavailable" as const, code });

async function load(version: Promise<RuntimeVersion | undefined>, historical: boolean) {
  let row;
  try {
    row = await version;
  } catch (e) {
    if (
      e instanceof Error &&
      (e.message === "RELEASE_INTEGRITY" || e.message === "OUTSIDE_EFFECTIVE_INTERVAL")
    )
      return unavailable(e.message);
    return unavailable("REGISTRY_UNAVAILABLE");
  }
  if (!row) return unavailable(historical ? "HISTORY_UNAVAILABLE" : "NO_APPROVED_CONTENT");
  try {
    const execution = parseRuntimeRelease(row, sha256);
    const { effectiveFrom, effectiveUntil } = execution.scope;
    if (
      !historical &&
      (row.checkedAt < effectiveFrom ||
        (effectiveUntil !== null && row.checkedAt >= effectiveUntil))
    )
      return unavailable("OUTSIDE_EFFECTIVE_INTERVAL");
    return {
      status: "ready" as const,
      pin: Object.freeze(row.pin),
      execution,
      checkedAt: row.checkedAt,
    };
  } catch (e) {
    return unavailable(
      e instanceof Error && e.message === "CONTENT_INCOMPATIBLE"
        ? "CONTENT_INCOMPATIBLE"
        : "RELEASE_INTEGRITY",
    );
  }
}

/** Internal material for the coordinator. The registry is deployment-owned.
 * A lookup does not reserve a match, authorize a player or replace final locks. */
export function versionSource(database: DojoDatabase, registry: Registry) {
  const versions = releaseReader(database, registry);
  return {
    resolveForNewMatch: (scope: Channel) => load(versions.active(scope), false),
    readCatalogRevision: (scope: Channel, revision: number) =>
      load(versions.catalog(scope, revision), true),
    readHistoricalVersion: (pin: SelectionPin) => load(versions.history(pin), true),
  };
}

export function approvedContent(database: DojoDatabase, registry: Registry) {
  const source = versionSource(database, registry);
  async function stable(lookup: ReturnType<typeof load>) {
    const row = await lookup;
    if (row.status !== "ready") return row;
    const { checkedAt: _checked, ...version } = row;
    return version;
  }
  return {
    resolveForNewMatch: (scope: Channel) => stable(source.resolveForNewMatch(scope)),
    readHistoricalVersion: (pin: SelectionPin) => stable(source.readHistoricalVersion(pin)),
  };
}
