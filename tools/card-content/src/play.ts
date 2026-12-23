import { expandDeck, type LoadedPackage, type PresetDeck } from "@open-poke-dojo/cards";
import { replayMatch, splitMixSeed, type MatchConfig } from "@open-poke-dojo/engine";
import { materialize } from "@open-poke-dojo/rules";
import { runSimulatedMatch } from "@open-poke-dojo/simulator";

export function playPair(pkg: LoadedPackage, seed: number, a?: string, b?: string) {
  const { presets } = pkg;
  if (a === undefined && b === undefined && presets.length === 2) {
    a = presets[0]!.id;
    b = presets[1]!.id;
  }
  if (!a || !b) throw Error("Specify --a and --b or supply exactly two presets");
  const left = presets.find((d) => d.id === a),
    right = presets.find((d) => d.id === b);
  if (!left || !right) throw Error("Unknown preset: " + (!left ? a : b));
  if (left.format !== right.format)
    throw Error(`FORMAT_MISMATCH: ${left.id} (${left.format}) vs ${right.id} (${right.format})`);
  const { content, rules } = pkg.profiles[left.format]!;

  function play(A: PresetDeck, B: PresetDeck, swapPolicies: boolean) {
    const material = materialize(content, rules, {
      A: expandDeck(A.cards),
      B: expandDeck(B.cards),
    });
    const matchId = A.id + "/" + B.id;
    if (!material) throw Error("PAIR_UNAVAILABLE: " + matchId);
    const config: MatchConfig = {
      matchId,
      rules: material.rules,
      content: material.content,
      decks: material.rosters,
      random: { version: "xoshiro128ss-v1", seed: splitMixSeed(seed) },
    };
    const { state, turns, commits, ended, invariantViolations } = runSimulatedMatch({
      ...config,
      seed,
      swapPolicies,
    });
    if (invariantViolations.length)
      throw Error(matchId + " invariant: " + JSON.stringify(invariantViolations[0]));
    if (!ended || !state.result) throw Error(matchId + " unfinished after " + commits + " commits");
    const replay = replayMatch(config, state.inputs, state);
    if (replay.status !== "verified")
      throw Error(matchId + " replay " + replay.status + " at " + replay.at + ": " + replay.field);
    return {
      A: A.id,
      B: B.id,
      turns,
      commits,
      winner: state.result.winner,
      reason: state.result.reason,
      replay: replay.status,
    };
  }
  // Keep the engine seed fixed. Each participant takes its policy stream to the other seat.
  return { seed, games: [play(left, right, false), play(right, left, true)] };
}
