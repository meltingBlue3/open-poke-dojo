// Test author acting as the reviewer for deliberate fixture changes. Production
// build/membership never writes pins or endorses edited rosters/definitions.
import { canonicalBytes } from "@open-poke-dojo/cards";
import { bindingsDigest, factsDigest, rosterDigest } from "../src/membership.js";
import { sha256 } from "../src/hash.js";
import type { Authoring } from "../src/membership-schema.js";
export function reviewFixture(plan: Authoring) {
  const prints = new Map(plan.prints.map((p) => [p.printId, p]));
  const revs = new Map(
    plan.revisions.map((r) => [
      r.definition.definitionId,
      { gameplayId: r.definition.gameplayId, digest: sha256(canonicalBytes(r)) },
    ]),
  );
  for (const f of plan.formats) {
    if (f.membership.kind === "reviewed-practice") {
      f.membership.rosters = plan.presets
        .filter((p) => p.format === f.id)
        .map((p) => ({ presetId: p.id, sha256: rosterDigest(p, prints) }));
    } else {
      const m = f.membership;
      const p = plan.eligibility.policies.find(
        (p) => p.id === m.policyId && p.revision === m.revision,
      )!;
      m.policySha256 = sha256(canonicalBytes(p));
      m.factsSha256 = factsDigest(plan.eligibility.facts);
    }
    f.bindingReview.sha256 = bindingsDigest(f, revs);
  }
  return plan;
}
