import {
  seats,
  reachableContent,
  type MatchContentBundle,
  type MatchRuleset,
  validateDeck,
  findScriptResolutionErrors,
  type CardScriptSet,
  unresolvedCombination,
  type SeatId,
} from "@open-poke-dojo/engine";

export interface MatchMaterial {
  content: MatchContentBundle;
  rules: MatchRuleset;
  rosters: Record<SeatId, string[]>;
}

// Validate the two complete rosters before reducing the catalog. Effects, grants
// and alternate roles live on each definition and travel with it.
export function materialize(
  source: MatchContentBundle,
  rules: MatchRuleset,
  rosters: MatchMaterial["rosters"],
  behaviors?: CardScriptSet,
): MatchMaterial | null {
  if (!seats.every((s) => validateDeck(rosters[s], source, rules))) return null;
  const ids = [...rosters.A, ...rosters.B];
  if (
    unresolvedCombination(source, ids) ||
    findScriptResolutionErrors(source, ids, behaviors).length
  )
    return null;
  const content = reachableContent(source, ids);
  return structuredClone({
    content,
    rosters,
    rules: {
      ...rules,
      strictCombinationAdmission: true,
    },
  });
}
