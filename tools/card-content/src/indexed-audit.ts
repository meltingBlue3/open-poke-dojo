import {
  normalizePackageBody,
  visitPackageProfiles,
  type PackageBody,
  type ResolvedProfile,
} from "@open-poke-dojo/cards";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { indexedPackageSha } from "./indexed-digest.js";

export function visitAuditedProfiles(
  body: PackageBody,
  visit?: (f: PackageBody["formats"][number], profile: ResolvedProfile) => void,
) {
  const blockedPairs: string[] = [];
  visitPackageProfiles(body, (f, profile) => {
    // Same gate for lock review and release publication. This is an offline
    // cross-profile/package audit, not work to repeat when a server opens it.
    const audit = auditContentBundle(
      profile.content,
      profile.catalog,
      body.presets.filter((p) => p.format === f.id),
      profile.rules,
    );
    if (!audit.ok) throw Error(f.id + ": " + audit.errors.join("\n"));
    blockedPairs.push(...audit.blockedPairs);
    visit?.(f, profile);
  });
  return blockedPairs;
}

export function auditIndexedBody(source: unknown) {
  const body = normalizePackageBody(source);
  return {
    version: body.version,
    sha256: indexedPackageSha(body),
    blockedPairs: visitAuditedProfiles(body),
  };
}
