import { canonicalBytes } from "@open-poke-dojo/cards";
import { compileEligibility, type PrintFacts } from "@open-poke-dojo/format-policy";
import { authoringSchema, type Authoring } from "./membership-schema.js";
import { sha256 } from "./hash.js";

type Profile = Authoring["formats"][number];
type Print = Authoring["prints"][number];
type Preset = Authoring["presets"][number];
type PolicyResult = ReturnType<ReturnType<typeof compileEligibility>>;
const hash = (obj: unknown) => sha256(canonicalBytes(obj));
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function index<T, K>(rows: T[], key: (r: T) => K, kind: string) {
  const result = new Map<K, T>();
  for (const r of rows) {
    const k = key(r);
    if (result.has(k)) throw Error("DUPLICATE_" + kind + ": " + String(k));
    result.set(k, r);
  }
  return result;
}
function get<T, K>(map: Map<K, T>, key: K, kind: string) {
  const value = map.get(key);
  if (value === undefined) throw Error("UNKNOWN_" + kind + ": " + String(key));
  return value;
}
function pin(stored: string, computed: string, scope: string) {
  if (stored !== computed)
    throw Error(
      "STALE_REVIEW: " + scope + "; inspect the change before accepting computed " + computed,
    );
}
export function rosterDigest(preset: Preset, prints: Map<number, Print>) {
  const members = preset.cards.map(({ printId, count }) => {
    const p = get(prints, printId, "ROSTER_PRINT");
    return {
      printId,
      count,
      gameplayId: p.gameplayId,
      setCode: p.setCode ?? null,
      collectorNumber: p.collectorNumber ?? null,
    };
  });
  return hash({ id: preset.id, format: preset.format, members });
}
export function bindingsDigest(
  f: Pick<
    Profile,
    | "id"
    | "effectiveDefinitions"
    | "membership"
    | "firstTurn"
    | "toolsAreItems"
    | "unresolvedCombinations"
  >,
  revisions: Map<string, { gameplayId: string; digest: string }>,
) {
  const { kind, policyId, revision, asOf } = f.membership;
  return hash({
    format: f.id,
    scope: {
      kind,
      policyId,
      revision,
      asOf,
      ...(f.membership.kind === "source-policy" ? { mode: f.membership.mode } : {}),
    },
    rules: {
      firstTurn: f.firstTurn ?? { attack: false, supporter: false },
      toolsAreItems: f.toolsAreItems ?? false,
      unresolvedCombinations: f.unresolvedCombinations
        .map((g) => [...g].sort())
        .sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b))),
    },
    bindings: [...f.effectiveDefinitions]
      .sort((a, b) => compare(a.gameplayId, b.gameplayId))
      .map((b) => {
        const r = get(revisions, b.definitionId, "DEFINITION");
        if (r.gameplayId !== b.gameplayId)
          throw Error("DEFINITION_OWNER_MISMATCH: " + b.definitionId);
        return { ...b, revisionSha256: r.digest };
      }),
  });
}
type Practice = Extract<Profile["membership"], { kind: "reviewed-practice" }>;
function practiceMembers(
  format: string,
  basis: Practice,
  presets: Map<string, Preset>,
  prints: Map<number, Print>,
) {
  const members = new Map<number, string[]>();
  const admit = (id: number, reason: string) =>
    members.set(id, [...(members.get(id) ?? []), reason].sort());
  for (const r of index(basis.rosters, (r) => r.presetId, "ROSTER_REVIEW").values()) {
    const p = get(presets, r.presetId, "PRESET");
    if (p.format !== format) throw Error("CROSS_FORMAT_ROSTER: " + p.id);
    pin(r.sha256, rosterDigest(p, prints), "roster " + p.id);
    for (const c of p.cards) admit(c.printId, p.id);
  }
  for (const e of index(basis.exceptions, (e) => e.printId, "PRACTICE_EXCEPTION").values()) {
    const p = get(prints, e.printId, "EXCEPTION_PRINT");
    if (
      p.gameplayId !== e.gameplayId ||
      p.setCode !== e.setCode ||
      p.collectorNumber !== e.collectorNumber
    )
      throw Error("STALE_EXCEPTION_IDENTITY: " + p.printId);
    if (members.has(p.printId)) throw Error("REDUNDANT_PRACTICE_EXCEPTION: " + p.printId);
    admit(p.printId, "exception:" + p.printId);
  }
  return members;
}
const unknown = (reason: string) => ({ verdict: "unknown" as const, reason });
export function factsDigest(rows: Authoring["eligibility"]["facts"]) {
  return hash([...rows].sort((a, b) => a.printId - b.printId).map((r) => [r.printId, hash(r)]));
}
type Trace = false | { format?: string; printIds?: ReadonlySet<number> };
export function deriveMembership(input: unknown, trace: Trace = {}) {
  const { eligibility, formats, ...rest } = authoringSchema.parse(input);
  const prints = index(rest.prints, (p) => p.printId, "PRINT");
  const ordered = [...prints.values()].sort((a, b) => a.printId - b.printId);
  const presets = index(rest.presets, (p) => p.id, "PRESET");
  const revisions = index(
    rest.revisions.map((r) => ({
      id: r.definition.definitionId,
      gameplayId: r.definition.gameplayId,
      digest: hash(r),
    })),
    (r) => r.id,
    "DEFINITION",
  );
  const policyKey = (id: string, rev: string) => JSON.stringify([id, rev]);
  const policies = index(eligibility.policies, (p) => policyKey(p.id, p.revision), "POLICY");
  const factsById = index(eligibility.facts, (f) => f.printId, "FACT_PRINT");
  const factsByKey = index(eligibility.facts, (f) => f.facts.key, "FACT_KEY");
  const facts: PrintFacts[] = [];
  const unresolved = new Map<number, string>();
  const identity = (p: Print) => JSON.stringify([p.setCode, p.collectorNumber]);
  const numberCounts = new Map<string, number>();
  for (const p of ordered) {
    const k = identity(p);
    numberCounts.set(k, (numberCounts.get(k) ?? 0) + 1);
  }
  for (const { printId, gameplayId, facts: f } of factsById.values()) {
    const p = get(prints, printId, "FACT_PRINT");
    if (
      p.gameplayId !== gameplayId ||
      (p.setCode && f.product && f.product !== p.setCode) ||
      (p.collectorNumber && f.number && f.number !== p.collectorNumber)
    )
      throw Error("FACT_PRINT_IDENTITY_MISMATCH: " + printId);
    // A conflicting crosswalk is invalid; incomplete or ambiguous evidence
    // remains unknown for this print (also exclude it as a reprint witness).
    if (!p.setCode || !f.product || !p.collectorNumber || !f.number)
      unresolved.set(printId, "incomplete_print_identity");
    else if (numberCounts.get(identity(p)) !== 1)
      unresolved.set(printId, "ambiguous_print_identity");
    else facts.push(f);
  }
  const factsSha256 = factsDigest(eligibility.facts);
  const reviewedFormats = index(formats, (f) => f.id, "FORMAT");
  if (trace && trace.format !== undefined) get(reviewedFormats, trace.format, "TRACE_FORMAT");
  if (trace && trace.printIds) for (const id of trace.printIds) get(prints, id, "TRACE_PRINT");
  const evaluators = new Map<string, ReturnType<typeof compileEligibility>>();
  const reports = [];
  const result = [];
  for (const { membership: m, bindingReview, ...format } of reviewedFormats.values()) {
    const { id } = format;
    const bindings = index(format.effectiveDefinitions, (b) => b.gameplayId, "BINDING");
    pin(
      bindingReview.sha256,
      bindingsDigest({ ...format, membership: m }, revisions),
      "effective definitions " + id,
    );
    const k = policyKey(m.policyId, m.revision);
    const policy = m.kind === "source-policy" ? get(policies, k, "POLICY_REVISION") : undefined;
    if (m.kind === "source-policy" && policy) {
      pin(m.policySha256, hash(policy), "policy " + k);
      pin(m.factsSha256, factsSha256, "fact snapshot " + k);
    }
    if (policy && !evaluators.has(k)) {
      for (const link of policy.practiceReprints) {
        const a = factsByKey.get(link.print.key),
          w = factsByKey.get(link.witness.key);
        if (a && w && a.gameplayId !== w.gameplayId)
          throw Error("REPRINT_GAMEPLAY_MISMATCH: " + link.id);
      }
      if (facts.length) evaluators.set(k, compileEligibility(policy, facts));
    }
    const pool =
      m.kind === "reviewed-practice" ? practiceMembers(id, m, presets, prints) : undefined;
    const playablePrintIds: number[] = [];
    const used = new Set<string>();
    const includeTrace = trace !== false && (trace.format === undefined || trace.format === id);
    const counts = { registered: ordered.length, eligible: 0, illegal: 0, unknown: 0, selected: 0 };
    const decisions = ordered.flatMap((p) => {
      const f = unresolved.has(p.printId) ? undefined : factsById.get(p.printId)?.facts;
      const noFacts = unresolved.get(p.printId) ?? "no_reviewed_facts";
      const ruled: PolicyResult | undefined =
        m.kind === "source-policy" && f ? evaluators.get(k)!(f.key, m.asOf, m.mode) : undefined;
      const selected = pool?.get(p.printId) ?? [];
      const allowed = ruled ? ruled.decision.verdict === "legal" : selected.length > 0;
      const b = bindings.get(p.gameplayId);
      if (allowed && b) {
        playablePrintIds.push(p.printId);
        used.add(p.gameplayId);
      }
      const strict = ruled?.physicalEligibility.verdict;
      if (strict === "legal") counts.eligible++;
      else if (strict === "illegal") counts.illegal++;
      else counts.unknown++;
      if (allowed && b) counts.selected++;
      if (!includeTrace || (trace && trace.printIds && !trace.printIds.has(p.printId))) return [];
      return [
        {
          printId: p.printId,
          gameplayId: p.gameplayId,
          physicalEligibility:
            ruled?.physicalEligibility ?? unknown(pool ? "practice_only" : noFacts),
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
          binding: b
            ? { status: "reviewed", definitionId: b.definitionId }
            : { status: "not_reviewed" },
          selectedForBuild: allowed && !!b,
        },
      ];
    });
    if (includeTrace)
      reports.push({
        format: id,
        membership: m,
        ...(policy ? { policySha256: hash(policy), policyEvidence: policy.evidence } : {}),
        bindingReview,
        counts,
        decisions,
      });
    result.push({
      ...format,
      playablePrintIds,
      effectiveDefinitions: format.effectiveDefinitions.filter((b) => used.has(b.gameplayId)),
    });
  }
  // Never relax unresolved pair isolation. The v2 writer also validates every
  // published preset against exactly the derived profile and validates the DSL.
  return {
    body: { ...rest, formats: result },
    report: { version: rest.version, formats: reports },
  };
}
