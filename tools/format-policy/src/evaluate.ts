import {
  requestSchema,
  policySchema,
  printTable,
  day,
  modeSchema,
  type Evidence,
  type Policy,
  type PrintFacts,
  type Request,
  type Rule,
} from "./model.js";

type Verdict = "legal" | "illegal" | "unknown";
export interface Finding {
  verdict: Verdict;
  reason: string;
  clauseIds: string[];
  missing: string[];
  evidence: Evidence[];
}
function finding(
  verdict: Verdict,
  reason: string,
  rules: Rule[] = [],
  missing: string[] = [],
): Finding {
  return {
    verdict,
    reason,
    clauseIds: rules.map((r) => r.id).sort(),
    missing: [...new Set(missing)].sort(),
    evidence: rules.map((r) => r.evidence),
  };
}
function inWindow(w: { from: string; until: string } | undefined, on: string) {
  return !w || (w.from <= on && on < w.until);
}
function match(r: Rule, p: PrintFacts) {
  const w = r.where,
    terms: [string, boolean | undefined][] = [];
  const test = (field: string, actual: string | undefined, expected: string) =>
    terms.push([field, actual === undefined ? undefined : actual === expected]);
  if (w.key) test("key", p.key, w.key);
  if (w.revision) test("revision", p.revision, w.revision);
  if (w.name) test("name", p.name, w.name);
  if (w.product) test("product", p.product, w.product);
  if (w.number) test("number", p.number, w.number);
  if (w.seriesIn)
    terms.push(["series", p.series === undefined ? undefined : w.seriesIn.includes(p.series)]);
  if (w.numberForm)
    terms.push(["number", p.number === undefined ? undefined : /^\d{3}\/30th-P$/u.test(p.number)]);
  if (w.markIn)
    terms.push([
      "mark",
      p.mark === undefined ? undefined : p.mark !== null && w.markIn.includes(p.mark),
    ]);
  if (w.hasMark !== undefined)
    terms.push(["mark", p.mark === undefined ? undefined : (p.mark !== null) === w.hasMark]);
  if (w.ability)
    terms.push([
      "abilities",
      p.abilities?.observed.includes(w.ability) ? true : p.abilities?.complete ? false : undefined,
    ]);
  if (w.attack)
    terms.push([
      "attacks",
      p.attacks?.observed.includes(w.attack) ? true : p.attacks?.complete ? false : undefined,
    ]);
  const missing = terms.filter(([, b]) => b === undefined).map(([k]) => k);
  return {
    rule: r,
    state: terms.some(([, b]) => b === false) ? "no" : missing.length ? "unknown" : "yes",
    missing,
  };
}
function activeMatches(policy: Policy, p: PrintFacts, on: string) {
  return policy.rules.filter((r) => inWindow(r.window, on)).map((r) => match(r, p));
}
function banAssessment(matches: ReturnType<typeof match>[], policy: Policy): Finding | undefined {
  const yesBans = matches.filter((m) => m.rule.kind === "ban" && m.state === "yes");
  if (yesBans.length)
    return finding(
      "illegal",
      "banned",
      yesBans.map((m) => m.rule),
    );
  const unknownBans = matches.filter((m) => m.rule.kind === "ban" && m.state === "unknown");
  // Unresolved bans must also remain visible to the practice decision, even if
  // physical release separately rules this print out at the historical date.
  if (unknownBans.length || policy.banCoverage === "partial")
    return finding(
      "unknown",
      unknownBans.length ? "possible_ban" : "ban_list_partial",
      unknownBans.map((m) => m.rule),
      unknownBans.flatMap((m) => m.missing),
    );
  return undefined;
}
function physical(policy: Policy, p: PrintFacts, on: string): Finding {
  if (!inWindow(policy.window, on)) return finding("unknown", "outside_reviewed_dates");
  if (p.region !== policy.region || p.language !== policy.language)
    return finding("unknown", "outside_reviewed_scope");
  const matches = activeMatches(policy, p, on);
  const ban = banAssessment(matches, policy);
  if (ban?.verdict === "illegal") return ban;
  if (p.release?.kind === "on" && on < p.release.date)
    return finding("illegal", "not_yet_released");
  if (ban) return ban;
  const yes = matches.filter((m) => m.rule.kind !== "ban" && m.state === "yes");
  const possible = matches.filter((m) => m.rule.kind !== "ban" && m.state === "unknown");
  if (!yes.length) {
    if (possible.length)
      return finding(
        "unknown",
        "missing_allow_facts",
        possible.map((m) => m.rule),
        possible.flatMap((m) => m.missing),
      );
    return policy.allowCoverage === "closed"
      ? finding("illegal", "outside_closed_pool")
      : finding("unknown", "allow_list_partial");
  }
  if (!p.release || on < p.release.date)
    return finding(
      "unknown",
      "release_unconfirmed",
      yes.map((m) => m.rule),
      ["release"],
    );
  return finding(
    "legal",
    "permitted",
    yes.map((m) => m.rule),
  );
}
function tag(f: Finding, p: PrintFacts, policy: Policy): Finding {
  const refs = [
    policy.evidence,
    ...p.evidence,
    ...(p.release ? [p.release.evidence] : []),
    ...f.evidence,
  ];
  const key = (e: Evidence) => JSON.stringify([e.uri, e.revision, e.locator]);
  const sorted = new Map(refs.map((e) => [key(e), e]));
  return { ...f, evidence: [...sorted.keys()].sort().map((k) => ({ ...sorted.get(k)! })) };
}
/** A catalogue join is sufficient only for the named practice projection,
 * never for rewriting the physical finding or recursively resolving a proxy. */
function practiceProductFacts(policy: Policy, p: PrintFacts, on: string): PrintFacts | undefined {
  const product = p.practiceProduct;
  if (
    !product ||
    p.release ||
    !inWindow(policy.window, on) ||
    p.region !== policy.region ||
    p.language !== policy.language
  )
    return undefined;
  return {
    ...p,
    evidence: [...p.evidence, ...product.evidence],
    ...(p.series || !product.series ? {} : { series: product.series }),
    ...(p.abilities && product.completeAbilities
      ? { abilities: { ...p.abilities, complete: true } }
      : {}),
    release: { kind: "on", date: product.saleOn, evidence: product.evidence[0]! },
  };
}
function indexPrints(prints: PrintFacts[]) {
  return new Map(prints.map((p) => [p.key, p]));
}
// Validate once, then resolve multiple prints without rescanning the whole catalog.
export function compileEligibility(policyInput: unknown, printsInput: unknown) {
  const policy = policySchema.parse(policyInput),
    byKey = indexPrints(printTable.parse(printsInput));
  return (key: string, on: string, mode: Request["mode"]) =>
    resolve(policy, byKey, key, day.parse(on), modeSchema.parse(mode));
}
export function evaluatePolicy(input: unknown) {
  const r = requestSchema.parse(input);
  return resolve(r.policy, indexPrints(r.prints), r.key, r.on, r.mode);
}
function resolve(
  policy: Policy,
  byKey: Map<string, PrintFacts>,
  key: string,
  on: string,
  mode: Request["mode"],
) {
  const p = byKey.get(key);
  if (!p) throw Error("Missing subject print: " + key);
  const strict = tag(physical(policy, p, on), p, policy);
  let decision = strict;
  let practiceWitness:
    { key: string; revision: string; physicalVerdict: Verdict; reason: string } | undefined;
  if (
    mode === "practice" &&
    [
      "not_yet_released",
      "release_unconfirmed",
      "outside_closed_pool",
      "allow_list_partial",
      "missing_allow_facts",
    ].includes(strict.reason)
  ) {
    const scoped = policy.practiceReprints.filter(
      (x) => x.print.key === p.key && inWindow(x.window, on),
    );
    const link = scoped.find((x) => x.print.revision === p.revision);
    if (scoped.length) {
      const veto = banAssessment(activeMatches(policy, p, on), policy);
      const witness = link && byKey.get(link.witness.key);
      if (veto) decision = tag(veto, p, policy);
      else if (!link || !witness || witness.revision !== link.witness.revision) {
        const relevant = link ? [link] : scoped;
        decision = tag(
          {
            ...finding("unknown", "unverified_reprint_witness"),
            clauseIds: relevant.map((l) => l.id).sort(),
            evidence: relevant.map((l) => l.evidence),
          },
          p,
          policy,
        );
      } else {
        // Existing practice reprints still require a strictly legal witness.
        // The exceptional later-art route uses the exact *catalogue* dates
        // pinned by this link and only a directly evaluated eligible old print.
        const w = tag(physical(policy, witness, on), witness, policy);
        const dates = link.catalogWitness;
        const catalog =
          dates &&
          w.reason === "release_unconfirmed" &&
          p.name !== undefined &&
          p.name === witness.name &&
          witness.mark !== undefined &&
          witness.mark !== null &&
          dates.subjectSaleOn > on &&
          dates.witnessSaleOn <= on &&
          p.practiceProduct?.saleOn === dates.subjectSaleOn &&
          witness.practiceProduct?.saleOn === dates.witnessSaleOn &&
          practiceProductFacts(policy, p, on)
            ? practiceProductFacts(policy, witness, on)
            : undefined;
        const c = catalog && tag(physical(policy, catalog, on), catalog, policy);
        const viaCatalog = c?.verdict === "legal";
        const verified = dates ? viaCatalog : w.verdict === "legal";
        const findingBasis = viaCatalog ? c : w;
        practiceWitness = {
          key: witness.key,
          revision: witness.revision,
          physicalVerdict: w.verdict,
          reason: w.reason,
        };
        decision = tag(
          {
            verdict: verified ? "legal" : "unknown",
            reason: verified
              ? viaCatalog
                ? "reviewed_catalog_practice_reprint"
                : "verified_practice_reprint"
              : dates
                ? "catalog_witness_not_reviewed"
                : "witness_not_strictly_legal",
            missing: findingBasis.missing,
            clauseIds: [link.id, ...findingBasis.clauseIds].sort(),
            evidence: [
              link.evidence,
              ...findingBasis.evidence,
              ...(viaCatalog ? p.practiceProduct!.evidence : []),
            ],
          },
          p,
          policy,
        );
      }
    }
  }
  // A sale date belongs to the reviewed product cohort, not to the official
  // print record. Reprint links must resolve on their own exact evidence; no
  // silent fallback to the generic cohort projection if a reviewed link fails.
  const local = mode === "practice" ? practiceProductFacts(policy, p, on) : undefined;
  if (local) {
    const veto = banAssessment(activeMatches(policy, local, on), policy);
    if (veto) decision = tag(veto, local, policy);
    else if (
      decision.verdict !== "legal" &&
      strict.reason !== "banned" &&
      !policy.practiceReprints.some((x) => x.print.key === p.key && inWindow(x.window, on))
    ) {
      const cohort = physical(policy, local, on);
      const reason =
        cohort.reason === "permitted"
          ? "reviewed_product_practice"
          : cohort.reason === "not_yet_released"
            ? "before_practice_product_sale"
            : cohort.reason;
      decision = tag({ ...cohort, reason }, local, policy);
    }
  }
  return {
    policyId: policy.id,
    policyRevision: policy.revision,
    on,
    mode,
    print: { key: p.key, revision: p.revision },
    physicalEligibility: strict,
    ...(practiceWitness ? { practiceWitness } : {}),
    decision,
  };
}
