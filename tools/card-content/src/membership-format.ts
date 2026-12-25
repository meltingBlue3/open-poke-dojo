import {
  get,
  hash,
  type Profile,
  type Print,
  type Trace,
  type MembershipInput,
  type PolicyResult,
} from "./membership-input.js";
import { prepareFormat, type Evaluators } from "./membership-format-input.js";

type FormatInput = ReturnType<typeof prepareFormat>;
export type Locks = { lockedPrints: Map<number, string>; lockedRevisions: Map<string, string> };
type FormatLocks = Locks & {
  contributingFacts: Map<string, string>;
  bindings: Map<string, string>;
  playablePrintIds: number[];
};

const unknown = (reason: string) => ({ verdict: "unknown" as const, reason });

function definitionBinding(
  p: Print,
  allowed: boolean,
  { overrides, id }: FormatInput,
  { candidates, ready }: MembershipInput,
) {
  const group = candidates.get(p.gameplayId) ?? [];
  const only = group.length === 1 ? group[0] : undefined;
  const definitionId =
    overrides.get(p.gameplayId)?.definitionId ?? (only && ready.has(only) ? only : undefined);
  const ambiguous = group.length > 1 && group.some((v) => ready.has(v)) && !definitionId;
  if (allowed && ambiguous) throw Error("FORMAT_OVERRIDE_REQUIRED: " + id + "/" + p.gameplayId);
  return { definitionId, ambiguous };
}

function assessPrint(
  p: Print,
  format: FormatInput,
  input: MembershipInput,
  evaluators: Evaluators,
) {
  const { m, k, pool, publishedPool } = format;
  const { unresolved, factsById } = input;
  const f = unresolved.has(p.printId) ? undefined : factsById.get(p.printId)?.facts;
  const noFacts = unresolved.get(p.printId) ?? "no_reviewed_facts";
  const ruled: PolicyResult | undefined =
    m.kind === "source-policy" && f ? evaluators.get(k)!(f.key, m.asOf, m.mode) : undefined;
  const selected = pool?.get(p.printId) ?? [];
  const inPublishedPool = !publishedPool || publishedPool.has(p.printId);
  const allowed =
    inPublishedPool && (ruled ? ruled.decision.verdict === "legal" : selected.length > 0);
  return {
    f,
    noFacts,
    ruled,
    selected,
    inPublishedPool,
    allowed,
    ...definitionBinding(p, allowed, format, input),
  };
}

type Assessment = ReturnType<typeof assessPrint>;

function admitPrint(
  p: Print,
  definitionId: string,
  { f, ruled }: Assessment,
  { policy }: FormatInput,
  { revisions, factsByKey }: MembershipInput,
  { contributingFacts, bindings, playablePrintIds, lockedPrints, lockedRevisions }: FormatLocks,
) {
  if (ruled?.decision.reason === "reviewed_catalog_practice_reprint") {
    const link = policy!.practiceReprints.find(
      (l) => l.print.key === f!.key && l.print.revision === f!.revision,
    );
    if (link?.catalogWitness?.definitionId !== definitionId)
      throw Error("STALE_CATALOG_WITNESS_DEFINITION: " + p.printId);
  }
  playablePrintIds.push(p.printId);
  bindings.set(p.gameplayId, definitionId);
  lockedPrints.set(p.printId, hash(p));
  lockedRevisions.set(definitionId, get(revisions, definitionId, "DEFINITION").digest);
  // Only facts actually consulted to admit a playable print are pinned here.
  // Newly allowed and newly banned prints change the explicit membership below.
  if (ruled && f) {
    contributingFacts.set(f.key, hash(f));
    if (ruled.practiceWitness) {
      const w = get(factsByKey, ruled.practiceWitness.key, "WITNESS");
      contributingFacts.set(w.facts.key, hash(w.facts));
    }
  }
}

function printTrace(
  p: Print,
  { ruled, noFacts, selected, definitionId, ambiguous, inPublishedPool, allowed }: Assessment,
  { pool, publishedPool }: FormatInput,
) {
  return [
    {
      printId: p.printId,
      gameplayId: p.gameplayId,
      physicalEligibility: ruled?.physicalEligibility ?? unknown(pool ? "practice_only" : noFacts),
      admission:
        ruled?.decision ??
        (pool
          ? {
              verdict: selected.length ? "allowed_for_practice" : "not_reviewed",
              basis: selected,
            }
          : unknown(noFacts)),
      ...(ruled
        ? {
            factPin: ruled.print,
            ...(ruled.practiceWitness ? { practiceWitness: ruled.practiceWitness } : {}),
          }
        : {}),
      binding: definitionId
        ? { status: "reviewed", definitionId }
        : { status: ambiguous ? "needs_override" : "not_reviewed" },
      ...(publishedPool ? { inPublishedPool } : {}),
      selectedForBuild: allowed && !!definitionId,
    },
  ];
}

function recordCounts(
  counts: ReturnType<typeof initialCounts>,
  { ruled, allowed, definitionId }: Assessment,
) {
  const strict = ruled?.physicalEligibility.verdict;
  if (strict === "legal") counts.eligible++;
  else if (strict === "illegal") counts.illegal++;
  else counts.unknown++;
  if (allowed && definitionId) counts.selected++;
}
const initialCounts = (registered: number) => ({
  registered,
  eligible: 0,
  illegal: 0,
  unknown: 0,
  selected: 0,
});

export function compactPrintRanges(ids: readonly number[]): string {
  if (!ids.length) return "";
  const sorted = [...ids].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0]!,
    prev = sorted[0]!;
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    parts.push(start === prev ? String(start) : `${start}..${prev}`);
    if (cur !== undefined) start = prev = cur;
  }
  return parts.join(",");
}

export function deriveFormat(
  profile: Profile,
  input: MembershipInput,
  evaluators: Evaluators,
  locks: Locks,
  trace: Trace,
) {
  const context = prepareFormat(profile, input, evaluators);
  const { m, format, id, policy } = context;
  const { ordered } = input;
  const bindings = new Map<string, string>();
  const contributingFacts = new Map<string, string>();
  const playablePrintIds: number[] = [];
  const formatLocks = { ...locks, contributingFacts, bindings, playablePrintIds };
  const includeTrace = trace !== false && (trace.format === undefined || trace.format === id);
  const counts = initialCounts(ordered.length);
  const decisions = ordered.flatMap((p) => {
    const assessed = assessPrint(p, context, input, evaluators);
    const { allowed, definitionId } = assessed;
    if (allowed && definitionId) admitPrint(p, definitionId, assessed, context, input, formatLocks);
    recordCounts(counts, assessed);
    if (!includeTrace || (trace && trace.printIds && !trace.printIds.has(p.printId))) return [];
    return printTrace(p, assessed, context);
  });
  const report = includeTrace
    ? {
        format: id,
        membership: m,
        ...(policy ? { policySha256: hash(policy), policyEvidence: policy.evidence } : {}),
        counts,
        decisions,
      }
    : undefined;
  const lockedMembership =
    m.kind === "reviewed-practice"
      ? {
          kind: m.kind,
          policyId: m.policyId,
          revision: m.revision,
          asOf: m.asOf,
          rosters: m.rosters,
          exceptionsCount: m.exceptions.length,
          exceptionsSha256: hash(m.exceptions),
        }
      : m;
  const locked = {
    id,
    // Preserve rule switches, isolation, scope, selections and executable identities.
    rules: {
      firstTurn: format.firstTurn ?? { attack: false, supporter: false },
      toolsAreItems: format.toolsAreItems ?? false,
      unresolvedCombinations: format.unresolvedCombinations,
    },
    membership: lockedMembership,
    ...(policy
      ? {
          policySha256: hash(policy),
          contributingFactsCount: contributingFacts.size,
          contributingFactsSha256: hash(Object.fromEntries([...contributingFacts].sort())),
        }
      : {}),
    playableCount: playablePrintIds.length,
    playablePrints: compactPrintRanges(playablePrintIds),
    bindingsCount: bindings.size,
    bindingsSha256: hash(Object.fromEntries([...bindings].sort())),
  };
  const body = {
    ...format,
    playablePrintIds,
    effectiveDefinitions: Array.from(bindings, ([gameplayId, definitionId]) => ({
      gameplayId,
      definitionId,
    })),
  };
  return { report, locked, body };
}
