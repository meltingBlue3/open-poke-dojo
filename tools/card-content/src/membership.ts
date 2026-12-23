import { canonicalBytes } from "@open-poke-dojo/cards";
import { compileEligibility, type PrintFacts } from "@open-poke-dojo/format-policy";
import { authoringSchema, type Authoring } from "./membership-schema.js";
import { sha256 } from "./hash.js";

type Profile = Authoring["formats"][number];
type Print = Authoring["prints"][number];
type Preset = Authoring["presets"][number];
type PolicyResult = ReturnType<ReturnType<typeof compileEligibility>>;
const hash = (obj: unknown) => sha256(canonicalBytes(obj));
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
  for (const roster of index(basis.rosters, (r) => r, "ROSTER_REVIEW").values()) {
    const p = get(presets, roster, "PRESET");
    if (p.format !== format) throw Error("CROSS_FORMAT_ROSTER: " + p.id);
    for (const c of p.cards) {
      get(prints, c.printId, "ROSTER_PRINT");
      admit(c.printId, p.id);
    }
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
type Trace = false | { format?: string; printIds?: ReadonlySet<number> };
export function deriveMembership(input: unknown, trace: Trace = {}) {
  const { eligibility, formats, reviewedDefinitions, ...rest } = authoringSchema.parse(input);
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
  const ready = index(reviewedDefinitions, (id) => id, "REVIEWED_DEFINITION");
  for (const id of ready.keys()) get(revisions, id, "REVIEWED_DEFINITION");
  const candidates = new Map<string, string[]>();
  for (const { id, gameplayId } of revisions.values()) {
    const group = candidates.get(gameplayId) ?? [];
    group.push(id);
    candidates.set(gameplayId, group);
  }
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
  const reviewedFormats = index(formats, (f) => f.id, "FORMAT");
  if (trace && trace.format !== undefined) get(reviewedFormats, trace.format, "TRACE_FORMAT");
  if (trace && trace.printIds) for (const id of trace.printIds) get(prints, id, "TRACE_PRINT");
  const evaluators = new Map<string, ReturnType<typeof compileEligibility>>();
  const reports = [];
  const result = [];
  const lockedFormats = [];
  const lockedPrints = new Map<number, string>();
  const lockedRevisions = new Map<string, string>();
  for (const { membership: m, definitionOverrides = [], ...format } of reviewedFormats.values()) {
    const { id } = format;
    const overrides = index(definitionOverrides, (b) => b.gameplayId, "OVERRIDE");
    for (const b of overrides.values()) {
      const rev = get(revisions, b.definitionId, "DEFINITION");
      if (rev.gameplayId !== b.gameplayId)
        throw Error("DEFINITION_OWNER_MISMATCH: " + b.definitionId);
      if (!ready.has(b.definitionId)) throw Error("UNREVIEWED_OVERRIDE: " + b.definitionId);
    }
    const bindings = new Map<string, string>();
    const k = policyKey(m.policyId, m.revision);
    const policy = m.kind === "source-policy" ? get(policies, k, "POLICY_REVISION") : undefined;
    const contributingFacts = new Map<string, string>();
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
    let publishedPool: Set<number> | undefined;
    if (m.kind === "source-policy" && m.presetPracticePool) {
      if (m.mode !== "practice") throw Error("PRESET_POOL_REQUIRES_PRACTICE: " + id);
      publishedPool = new Set(
        rest.presets.filter((p) => p.format === id).flatMap((p) => p.cards.map((c) => c.printId)),
      );
      for (const link of policy!.practiceReprints) {
        const subject = factsByKey.get(link.print.key);
        const witness = factsByKey.get(link.witness.key);
        if (subject && witness && publishedPool.has(subject.printId))
          publishedPool.add(witness.printId);
      }
    }
    const playablePrintIds: number[] = [];
    const includeTrace = trace !== false && (trace.format === undefined || trace.format === id);
    const counts = { registered: ordered.length, eligible: 0, illegal: 0, unknown: 0, selected: 0 };
    const decisions = ordered.flatMap((p) => {
      const f = unresolved.has(p.printId) ? undefined : factsById.get(p.printId)?.facts;
      const noFacts = unresolved.get(p.printId) ?? "no_reviewed_facts";
      const ruled: PolicyResult | undefined =
        m.kind === "source-policy" && f ? evaluators.get(k)!(f.key, m.asOf, m.mode) : undefined;
      const selected = pool?.get(p.printId) ?? [];
      const inPublishedPool = !publishedPool || publishedPool.has(p.printId);
      const allowed =
        inPublishedPool && (ruled ? ruled.decision.verdict === "legal" : selected.length > 0);
      const group = candidates.get(p.gameplayId) ?? [];
      const only = group.length === 1 ? group[0] : undefined;
      const definitionId =
        overrides.get(p.gameplayId)?.definitionId ?? (only && ready.has(only) ? only : undefined);
      const ambiguous = group.length > 1 && group.some((v) => ready.has(v)) && !definitionId;
      if (allowed && ambiguous) throw Error("FORMAT_OVERRIDE_REQUIRED: " + id + "/" + p.gameplayId);
      if (allowed && definitionId) {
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
      const strict = ruled?.physicalEligibility.verdict;
      if (strict === "legal") counts.eligible++;
      else if (strict === "illegal") counts.illegal++;
      else counts.unknown++;
      if (allowed && definitionId) counts.selected++;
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
          binding: definitionId
            ? { status: "reviewed", definitionId }
            : { status: ambiguous ? "needs_override" : "not_reviewed" },
          ...(publishedPool ? { inPublishedPool } : {}),
          selectedForBuild: allowed && !!definitionId,
        },
      ];
    });
    if (includeTrace)
      reports.push({
        format: id,
        membership: m,
        ...(policy ? { policySha256: hash(policy), policyEvidence: policy.evidence } : {}),
        counts,
        decisions,
      });
    lockedFormats.push({
      id,
      // Preserve rule switches, isolation, scope, selections and executable identities.
      rules: {
        firstTurn: format.firstTurn ?? { attack: false, supporter: false },
        toolsAreItems: format.toolsAreItems ?? false,
        unresolvedCombinations: format.unresolvedCombinations,
      },
      membership: m,
      ...(policy
        ? { policySha256: hash(policy), contributingFacts: Object.fromEntries(contributingFacts) }
        : {}),
      playablePrintIds,
      bindings: Object.fromEntries(bindings),
    });
    result.push({
      ...format,
      playablePrintIds,
      effectiveDefinitions: Array.from(bindings, ([gameplayId, definitionId]) => ({
        gameplayId,
        definitionId,
      })),
    });
  }
  // Never relax unresolved pair isolation. The v2 writer also validates every
  // published preset against exactly the derived profile and validates the DSL.
  return {
    lock: {
      schemaVersion: 1,
      formats: lockedFormats,
      rosters: rest.presets.map((p) => ({
        id: p.id,
        format: p.format,
        cards: p.cards.map((c) => c.printId + "x" + c.count),
      })),
      printSha256: Object.fromEntries(lockedPrints),
      revisionSha256: Object.fromEntries(lockedRevisions),
    },
    body: { ...rest, formats: result },
    report: { version: rest.version, formats: reports },
  };
}
