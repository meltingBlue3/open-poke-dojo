import {
  seats,
  type GameplayCardId,
  type MatchContentBundle,
  type MatchRuleset,
  validateDeck,
  findBehaviorResolutionErrors,
  type CardBehaviorSet,
  unresolvedCombination,
  type SeatId,
} from "@open-poke-dojo/engine";

export interface MatchMaterial {
  content: MatchContentBundle;
  rules: MatchRuleset;
  rosters: Record<SeatId, number[]>;
}

// Validate the two complete rosters before reducing the catalog. Effects, grants
// and alternate roles live on each definition and travel with it.
export function materialize(
  source: MatchContentBundle,
  rules: MatchRuleset,
  rosters: MatchMaterial["rosters"],
  behaviors?: CardBehaviorSet,
): MatchMaterial | null {
  if (!seats.every((s) => validateDeck(rosters[s], source, rules))) return null;
  const ids = [...rosters.A, ...rosters.B];
  if (
    unresolvedCombination(source, ids) ||
    findBehaviorResolutionErrors(source, ids, behaviors).length
  )
    return null;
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
    rules: {
      ...rules,
      strictCombinationAdmission: true,
    },
  });
}
