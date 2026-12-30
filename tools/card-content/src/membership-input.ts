import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { canonicalBytes } from "@open-poke-dojo/cards";
import {
  equivalentPrintFacts,
  type compileEligibility,
  type PrintFacts,
} from "@open-poke-dojo/format-policy";
import { authoringSchema, type Authoring } from "./membership-schema.js";
import { sha256 } from "./hash.js";

export type Profile = Authoring["formats"][number];
export type Print = Authoring["prints"][number];
export type Preset = Authoring["presets"][number];
export type PolicyResult = ReturnType<ReturnType<typeof compileEligibility>>;
export const hash = (obj: unknown) => sha256(canonicalBytes(obj));
export function index<T, K>(rows: T[], key: (r: T) => K, kind: string) {
  const result = new Map<K, T>();
  for (const r of rows) {
    const k = key(r);
    if (result.has(k)) throw Error("DUPLICATE_" + kind + ": " + String(k));
    result.set(k, r);
  }
  return result;
}
export function get<T, K>(map: Map<K, T>, key: K, kind: string) {
  const value = map.get(key);
  if (value === undefined) throw Error("UNKNOWN_" + kind + ": " + String(key));
  return value;
}
export type Practice = Extract<Profile["membership"], { kind: "reviewed-practice" }>;
export type Trace = false | { format?: string; printIds?: ReadonlySet<string> };
type FactIndex = Map<string, Authoring["eligibility"]["facts"][number]>;
function ambiguousPrints(ordered: Print[], factsById: FactIndex) {
  const unresolved = new Map<string, string>();
  const groups = Map.groupBy(ordered, (p) => JSON.stringify([p.setCode, p.collectorNumber]));
  for (const group of groups.values()) {
    if (group.length < 2 || !group[0]!.setCode || !group[0]!.collectorNumber) continue;
    const rows = group.flatMap((p) => {
      const r = factsById.get(p.printId);
      return r && r.gameplayId === p.gameplayId && r.facts.product && r.facts.number ? [r] : [];
    });
    if (rows.length !== group.length || !equivalentPrintFacts(rows))
      for (const p of group) unresolved.set(p.printId, "ambiguous_print_identity");
  }
  return unresolved;
}
function reviewFacts(ordered: Print[], prints: Map<string, Print>, factsById: FactIndex) {
  const facts: PrintFacts[] = [];
  const unresolved = ambiguousPrints(ordered, factsById);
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
    if (unresolved.has(printId)) continue;
    if (!p.setCode || !f.product || !p.collectorNumber || !f.number)
      unresolved.set(printId, "incomplete_print_identity");
    else facts.push(f);
  }
  return { facts, unresolved };
}

export function prepareMembership(input: unknown, trace: Trace) {
  const { eligibility, formats, reviewedDefinitions, ...rest } = authoringSchema.parse(input);
  const prints = index(rest.prints, (p) => p.printId, "PRINT");
  const ordered = [...prints.values()].sort((a, b) => comparePrintId(a.printId, b.printId));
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
  const { facts, unresolved } = reviewFacts(ordered, prints, factsById);
  const reviewedFormats = index(formats, (f) => f.id, "FORMAT");
  if (trace && trace.format !== undefined) get(reviewedFormats, trace.format, "TRACE_FORMAT");
  if (trace && trace.printIds) for (const id of trace.printIds) get(prints, id, "TRACE_PRINT");
  return {
    rest,
    prints,
    ordered,
    presets,
    revisions,
    ready,
    candidates,
    policyKey,
    policies,
    factsById,
    factsByKey,
    facts,
    unresolved,
    reviewedFormats,
  };
}

export type MembershipInput = ReturnType<typeof prepareMembership>;
