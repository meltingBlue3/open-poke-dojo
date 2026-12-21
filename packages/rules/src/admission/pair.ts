import {
  seats,
  other,
  suppressionConflict,
  lookup,
  type GameplayCardId,
  type CardDefinitionId,
  type MatchContentBundle,
  type MatchRuleset,
  validateDeck,
  unresolvedCombination,
  type SeatId,
} from "@open-poke-dojo/engine";
import { assessDeck } from "./deck.js";
import { expandSupply } from "./supply.js";
import { indexPermissions } from "./permissions.js";
import { checkRestrictions } from "./restrictions.js";
import type {
  AdmissionCatalog,
  AdmissionContext,
  DeckSubmission,
  MatchMaterial,
  PairAssessment,
  PairIssue,
  RosterCopy,
  SlotReview,
  SupplyPath,
} from "./types.js";

// Validate the two complete rosters before reducing the catalog. Effects, grants
// and alternate roles live on each definition and travel with it.
export function materialize(
  source: MatchContentBundle,
  rules: MatchRuleset,
  rosters: MatchMaterial["rosters"],
): MatchMaterial | null {
  if (!seats.every((s) => validateDeck(rosters[s], source, rules))) return null;
  const ids = [...rosters.A, ...rosters.B];
  if (unresolvedCombination(source, ids)) return null;
  const content: MatchContentBundle = { version: source.version, prints: {}, definitions: {} };
  const needed = new Set<GameplayCardId>();
  for (const id of new Set(ids)) {
    const print = source.prints[id]!;
    content.prints[id] = print;
    needed.add(print.gameplayId);
  }
  for (const id of [...needed].sort()) content.definitions[id] = source.definitions[id]!;
  return structuredClone({
    content,
    rosters,
    rules: { ...rules, strictCombinationAdmission: true },
  });
}
const exhausted = Symbol("analysis budget");
export function assessPair(
  c: AdmissionCatalog,
  ctx: AdmissionContext,
  input: Record<SeatId, DeckSubmission>,
  options: { budget?: number } = {},
): PairAssessment {
  const decks = { A: assessDeck(c, ctx, input.A), B: assessDeck(c, ctx, input.B) };
  const issues: PairIssue[] = [],
    copies: RosterCopy[] = [],
    paths: SupplyPath[] = [];
  const detail = { decks, issues, copies, paths };
  if (!decks.A.legal || !decks.B.legal) return { ...detail, eligible: false, code: "DECK_INVALID" };
  for (const owner of seats)
    for (const [i, row] of input[owner].cards.entries()) {
      for (let copy = 1; copy <= row.count; copy++)
        copies.push({
          id: [owner, i + 1, copy].join(":"),
          owner,
          line: i + 1,
          copy,
          printId: row.printId,
        });
    }
  let restricted = false;
  function deny(issue: PairIssue, known = false) {
    issues.push(issue);
    restricted ||= known;
  }
  let remaining = options.budget ?? 100000;
  function spend() {
    if (!Number.isSafeInteger(remaining) || remaining-- <= 0) throw exhausted;
  }
  try {
    const sources = new Map<string, SlotReview>();
    for (const review of Object.values(c.prints)) {
      for (const slot of review.slots) {
        if (sources.has(slot.source))
          deny({ id: slot.source, reason: "ambiguous_source", paths: [] });
        sources.set(slot.source, slot);
      }
    }
    const definitions = new Map<
      CardDefinitionId,
      { gameplayId: GameplayCardId; revision: string }
    >();
    for (const copy of copies) {
      const review = c.prints[copy.printId]!;
      const other = definitions.get(review.definitionId);
      if (other && (other.gameplayId !== review.gameplayId || other.revision !== review.revision))
        deny({ id: review.definitionId, reason: "ambiguous_definition", paths: [] });
      definitions.set(review.definitionId, review);
    }
    const resolve = indexPermissions(c.permissions, sources, spend, deny);
    const known = new Set<string>(Object.values(c.content.definitions).map((d) => d.definitionId));
    for (const group of c.content.unresolvedCombinations ?? []) {
      if (!group.length || group.some((id) => !known.has(id)))
        deny({ id: "legacy", reason: "unknown_condition", paths: [] });
      else if (group.every((id) => definitions.has(id)))
        deny({ id: group.join("+"), reason: "unresolved_group", paths: [] }, true);
    }
    const origins = expandSupply(c, copies, paths, spend, deny, resolve);
    for (const side of seats) {
      const hit = (seat: SeatId, ...kinds: string[]) =>
        origins.findIndex(
          (o, i) => paths[i]!.actor === seat && kinds.some((k) => o.slot.traits.includes(k)),
        );
      const lock = hit(other(side), "trainer_lock");
      const protectedHand = hit(other(side), "rps_block");
      const paired = new Map<string, number[]>();
      for (const [i, o] of origins.entries()) {
        const p = paths[i]!;
        if (p.actor !== side) continue;
        if (protectedHand !== -1 && p.window === "M" && o.slot.traits.includes("borrow:rival_hand"))
          deny({ id: "protected_hand", reason: "engine_conflict", paths: [i, protectedHand] });
        if (
          (lock !== -1 || c.rules.trainerCheck) &&
          p.via === "native" &&
          o.slot.traits.includes("pair:2")
        ) {
          const group = paired.get(o.def.gameplayId) ?? [];
          group.push(i);
          paired.set(o.def.gameplayId, group);
          if (group.length === 2)
            deny({
              id: "paired_check",
              reason: "engine_conflict",
              paths: [...group, ...(lock === -1 ? [] : [lock])],
            });
        }
      }
      const first = hit(side, "suppress_active"),
        second = hit(other(side), "gas", "basic_lock");
      if (first !== -1 && second !== -1)
        deny({ id: "suppression", reason: "engine_conflict", paths: [first, second] });
    }
    // The engine conservatively checks all native printed abilities, even
    // when an evolution prerequisite is missing from this pair.
    if (!issues.some((x) => x.id === "suppression")) {
      const conflict = suppressionConflict((seat) =>
        copies.flatMap((copy) => {
          if (copy.owner !== seat) return [];
          const d = lookup(c.content, copy.printId);
          return d.category === "pokemon" ? d.abilities : [];
        }),
      );
      if (conflict) deny({ id: conflict.join("+"), reason: "engine_conflict", paths: [] });
    }
    checkRestrictions(c, paths, sources, spend, deny);
  } catch (error) {
    if (error !== exhausted) throw error;
    deny({ id: "budget", reason: "budget_exhausted", paths: [] });
    restricted = false;
  }
  if (issues.length)
    return { ...detail, eligible: false, code: restricted ? "PAIR_RESTRICTED" : "PAIR_UNPROVEN" };
  const rosters: MatchMaterial["rosters"] = { A: [], B: [] };
  for (const { owner, printId } of copies) rosters[owner].push(printId);
  const bundle = materialize(c.content, c.rules, rosters);
  if (!bundle) return { ...detail, eligible: false, code: "PAIR_UNPROVEN" };
  return { ...detail, eligible: true, code: "ELIGIBLE", bundle };
}
export function publicPairDecision(result: PairAssessment) {
  return result.eligible
    ? ({ eligible: true, code: "ELIGIBLE" } as const)
    : ({ eligible: false, code: "PAIR_UNAVAILABLE" } as const);
}
