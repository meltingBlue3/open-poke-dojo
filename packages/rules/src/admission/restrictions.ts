import { other, seats, type SeatId } from "@open-poke-dojo/engine";
import type {
  AdmissionCatalog,
  CombinationTerm,
  SupplyPath,
  PairIssue,
  SlotReview,
  Route,
} from "./types.js";

const routes: Route[] = [
  "native",
  "grant",
  "evolution",
  "attachment",
  "form",
  "own_hand",
  "rival_hand",
  "rival_discard",
  "rewrite",
  "borrow_rewritten",
];
function valid(t: CombinationTerm, sources: Map<string, SlotReview>) {
  return (
    Object.keys(t).every((k) =>
      [
        "source",
        "caller",
        "actor",
        "owner",
        "via",
        "zone",
        "role",
        "window",
        "minimum",
        "sameHost",
      ].includes(k),
    ) &&
    sources.has(t.source) &&
    (t.caller === undefined || sources.has(t.caller)) &&
    (t.minimum === undefined || (Number.isSafeInteger(t.minimum) && t.minimum > 0)) &&
    (t.sameHost === undefined || (typeof t.sameHost === "string" && !!t.sameHost)) &&
    (t.via === undefined || routes.includes(t.via)) &&
    (t.role === undefined ||
      ["pokemon", "trainer", "basic_energy", "special_energy", "pokemon_tool", "stadium"].includes(
        t.role,
      )) &&
    (t.zone === undefined || ["in_play", "hand", "attachment", "discard"].includes(t.zone)) &&
    (t.window === undefined || ["A5", "M", "continuous"].includes(t.window)) &&
    [t.actor, t.owner].every((x) => x === undefined || x === "self" || x === "other")
  );
}

function match(p: SupplyPath, t: CombinationTerm, anchor: SeatId) {
  return (
    p.source === t.source &&
    (t.via === undefined || p.via === t.via) &&
    (t.caller === undefined || p.caller === t.caller) &&
    (t.role === undefined || p.role === t.role) &&
    (t.zone === undefined || p.zone === t.zone) &&
    (t.window === undefined || p.window === t.window) &&
    (!t.actor || p.actor === (t.actor === "self" ? anchor : other(anchor))) &&
    (!t.owner || p.owner === (t.owner === "self" ? anchor : other(anchor)))
  );
}

/** A threshold counts distinct physical cards. Alternate paths through one
 * card never make two copies. All terms sharing a label use one actual host. */
function witness(terms: CombinationTerm[], paths: SupplyPath[], anchor: SeatId, spend: () => void) {
  const groups = new Map<string | number, Map<string, number[]>>();
  for (const [i, t] of terms.entries()) {
    const byHost = new Map<string, Map<string, number>>();
    for (const [j, p] of paths.entries()) {
      spend();
      if (!match(p, t, anchor)) continue;
      const host = t.sameHost ? p.host : "*";
      const ids = byHost.get(host) ?? new Map<string, number>();
      if (!ids.has(p.entity)) ids.set(p.entity, j);
      byHost.set(host, ids);
    }
    const key = t.sameHost ?? i;
    const prior = groups.get(key);
    const possible = new Map<string, number[]>();
    const min = t.minimum ?? 1;
    for (const [host, ids] of byHost) {
      if (ids.size < min || (prior && !prior.has(host))) continue;
      possible.set(host, [...(prior?.get(host) ?? []), ...[...ids.values()].slice(0, min)]);
    }
    if (!possible.size) return;
    groups.set(key, possible);
  }
  return [...groups.values()].flatMap((group) => group.values().next().value ?? []);
}

export function checkRestrictions(
  c: AdmissionCatalog,
  paths: SupplyPath[],
  sources: Map<string, SlotReview>,
  spend: () => void,
  deny: (issue: PairIssue, restricted?: boolean) => void,
) {
  const ids = new Set<string>();
  for (const r of c.exclusions) {
    spend();
    if (
      !r.id ||
      Object.keys(r).some((key) => !["all", "id", "verdict"].includes(key)) ||
      ids.has(r.id) ||
      !r.all.length ||
      !["restricted", "unproven"].includes(r.verdict) ||
      r.all.some((t) => !valid(t, sources))
    ) {
      deny({ id: r.id, reason: "unknown_condition", paths: [] });
      continue;
    }
    ids.add(r.id);
    for (const seat of seats) {
      const evidence = witness(r.all, paths, seat, spend);
      if (evidence) {
        deny({ id: r.id, reason: "combination", paths: evidence }, r.verdict === "restricted");
        break;
      }
    }
  }
}
