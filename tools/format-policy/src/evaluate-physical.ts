import type { Evidence, Policy, PrintFacts, Rule } from "./model.js";

export type Verdict = "legal" | "illegal" | "unknown";
export interface Finding {
  verdict: Verdict;
  reason: string;
  clauseIds: string[];
  missing: string[];
  evidence: Evidence[];
}
export function finding(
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
export function inWindow(w: { from: string; until: string } | undefined, on: string) {
  return !w || (w.from <= on && on < w.until);
}
type Terms = [string, boolean | undefined][];
type Where = Rule["where"];

function matchIdentity(w: Where, p: PrintFacts, terms: Terms) {
  const test = (field: string, actual: string | undefined, expected: string) =>
    terms.push([field, actual === undefined ? undefined : actual === expected]);
  if (w.key) test("key", p.key, w.key);
  if (w.revision) test("revision", p.revision, w.revision);
  if (w.name) test("name", p.name, w.name);
  if (w.product) test("product", p.product, w.product);
  if (w.number) test("number", p.number, w.number);
}
function matchPrintFacts(w: Where, p: PrintFacts, terms: Terms) {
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
}
function matchNamedSlots(w: Where, p: PrintFacts, terms: Terms) {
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
}
function match(r: Rule, p: PrintFacts) {
  const terms: Terms = [];
  matchIdentity(r.where, p, terms);
  matchPrintFacts(r.where, p, terms);
  matchNamedSlots(r.where, p, terms);
  const missing = terms.filter(([, b]) => b === undefined).map(([k]) => k);
  return {
    rule: r,
    state: terms.some(([, b]) => b === false) ? "no" : missing.length ? "unknown" : "yes",
    missing,
  };
}
export function activeMatches(policy: Policy, p: PrintFacts, on: string) {
  return policy.rules.filter((r) => inWindow(r.window, on)).map((r) => match(r, p));
}
export function banAssessment(
  matches: ReturnType<typeof match>[],
  policy: Policy,
): Finding | undefined {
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
      [
        ...unknownBans.flatMap((m) => m.missing),
        ...(policy.banCoverage === "partial" ? ["banCoverage"] : []),
      ],
    );
  return undefined;
}
export function physical(policy: Policy, p: PrintFacts, on: string): Finding {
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
      : finding("unknown", "allow_list_partial", [], ["allowCoverage"]);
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
export function tag(f: Finding, p: PrintFacts, policy: Policy): Finding {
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
