import { expandDeck, type LoadedPackage, type PresetDeck } from "@open-poke-dojo/cards";
import { replayMatch, splitMixSeed, type MatchConfig } from "@open-poke-dojo/engine";
import { DEFAULT_RULES_BEHAVIORS, materialize } from "@open-poke-dojo/rules";
import { runSimulatedMatch } from "@open-poke-dojo/simulator";

export function playPair(pkg: LoadedPackage, seed: number, a?: string, b?: string) {
  const { presets } = pkg;
  if (a === undefined && b === undefined) {
    if (pkg.formats.length === 1 && presets.length !== 2)
      throw Error("Specify --a and --b for a single format without exactly two presets");
    // Package order is authoritative. Prefer the last authored format with two
    // practice rosters, without hardcoding a release, format or card identity.
    const candidates = [...pkg.formats]
      .reverse()
      .map((format) => presets.filter((p) => p.format === format))
      .find((group) => group.length >= 2);
    if (!candidates) throw Error("No format has two practice presets; specify --a and --b");
    [a, b] = [candidates[0]!.id, candidates[1]!.id];
  }
  if (!a || !b) throw Error("Specify both --a and --b");
  const left = presets.find((d) => d.id === a),
    right = presets.find((d) => d.id === b);
  if (!left || !right) throw Error("Unknown preset: " + (!left ? a : b));
  if (left.format !== right.format)
    throw Error(`FORMAT_MISMATCH: ${left.id} (${left.format}) vs ${right.id} (${right.format})`);
  const { content, rules } = pkg.profiles[left.format]!;

  function play(A: PresetDeck, B: PresetDeck, swapPolicies: boolean) {
    const material = materialize(
      content,
      rules,
      {
        A: expandDeck(A.cards),
        B: expandDeck(B.cards),
      },
      DEFAULT_RULES_BEHAVIORS,
    );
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
    const replay = replayMatch(config, state.inputs, state, DEFAULT_RULES_BEHAVIORS);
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
