import { immutable, sameBytes } from "./candidate.js";
import { canonicalBytes, digestContent, readContentJson, type Sha256 } from "./codec.js";
import { starterCompatibility } from "./profile.js";
import { DecisionSchema } from "./release.js";
import { CandidateSchema, ExecutionSchema, instant, type Scope } from "./schema.js";

interface RuntimeDocuments {
  pin: {
    registryId: string;
    realm: "rehearsal" | "production";
    region: string;
    language: string;
    format: string;
    mode: Scope["modes"][number];
    decisionDigest: string;
    candidateDigest: string;
    executionDigest: string;
  };
  activatedAt: string;
  authority: string;
  evidenceDigest: string;
  descriptor: string;
  execution: string;
  decision: string;
}

const equal = (a: unknown, b: unknown) => sameBytes(canonicalBytes(a), canonicalBytes(b));
const decode = (text: string) => readContentJson(new TextEncoder().encode(text));

/** Only for immutable documents from the trusted activation view. It checks
 * content integrity, never grants a channel or chooses a version by itself. */
export function parseRuntimeRelease(row: RuntimeDocuments, sha256: Sha256) {
  const { pin } = row;
  const candidate = CandidateSchema.parse(decode(row.descriptor));
  const execution = ExecutionSchema.parse(decode(row.execution));
  const decision = DecisionSchema.parse(decode(row.decision));
  const { identity, scope, source, compatibility, build } = candidate.body;
  const activatedAt = instant.parse(row.activatedAt);
  if (
    identity.purpose !== "formal" ||
    source.kind !== "confirmed" ||
    !source.catalogNamespace.startsWith("source/") ||
    source.catalogNamespace !== execution.catalogNamespace ||
    candidate.candidateDigest !== pin.candidateDigest ||
    digestContent("candidate", candidate.body, sha256) !== pin.candidateDigest ||
    build.executionDigest !== pin.executionDigest ||
    digestContent("execution", execution, sha256) !== pin.executionDigest ||
    sha256(canonicalBytes(execution.dependencies)) !== build.dependenciesDigest ||
    !equal(scope, execution.scope) ||
    !equal(compatibility, execution.compatibility) ||
    execution.rules.version !== scope.rulesetVersion ||
    execution.rules.format !== scope.format ||
    digestContent("decision", decision, sha256) !== pin.decisionDigest ||
    decision.candidateDigest !== pin.candidateDigest ||
    decision.evidenceDigest !== row.evidenceDigest ||
    decision.action !== "approve" ||
    !equal(scope, decision.approvedScope) ||
    decision.authority !== row.authority ||
    !row.authority.startsWith(pin.realm + "/" + pin.registryId + "/") ||
    scope.region !== pin.region ||
    scope.language !== pin.language ||
    scope.format !== pin.format ||
    !scope.modes.includes(pin.mode) ||
    decision.decidedAt > activatedAt ||
    activatedAt < scope.effectiveFrom ||
    (scope.effectiveUntil !== null && activatedAt >= scope.effectiveUntil)
  )
    throw Error("RELEASE_INTEGRITY");
  if (!equal(compatibility, starterCompatibility(execution.dependencies)))
    throw Error("CONTENT_INCOMPATIBLE");
  return immutable(execution);
}
