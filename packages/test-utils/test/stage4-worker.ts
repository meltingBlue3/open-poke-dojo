import { parentPort, workerData } from "node:worker_threads";
import * as fc from "fast-check";
import { expandDeck } from "@open-poke-dojo/cards";
import {
  PRESET_DECKS,
  standardPlayableContent as bundle,
} from "@open-poke-dojo/test-utils/verification";
import { runSimulatedMatch } from "@open-poke-dojo/simulator";
const decks = PRESET_DECKS.map((d) => expandDeck(d.cards));
const seeds: number[] = [];
let total = 0;
const index = fc.integer({ min: 0, max: 3 });
fc.assert(
  fc.property(fc.integer(), index, index, (entropy, a, b) => {
    const seed =
      (workerData.worker * 5 + seeds.length) * 0x1000000 + ((entropy >>> 0) % 0xffff) * 128;
    seeds.push(seed);
    // Only the two rosters can enter play. Keep the full rules and all combinations.
    const ids = new Set([...decks[a]!, ...decks[b]!]);
    const prints = Object.fromEntries([...ids].map((id) => [id, bundle.prints[id]!]));
    const definitions = Object.fromEntries(
      Object.values(prints).map(({ gameplayId }) => [gameplayId, bundle.definitions[gameplayId]!]),
    );
    const content = {
      ...bundle,
      version: bundle.version + "-fuzz-" + a + "-" + b,
      prints,
      definitions,
    };
    let left = 125;
    while (left > 0) {
      const result = runSimulatedMatch({
        decks: { A: decks[a]!, B: decks[b]! },
        content,
        format: a === 3 || b === 3 ? "expanded" : "standard",
        difficulty: "beginner",
        seed: seed + left,
        maxCommits: left,
      });
      if (result.invariantViolations.length || !result.commits)
        throw Error(JSON.stringify(result.invariantViolations));
      left -= result.commits;
      total += result.commits;
    }
  }),
  {
    seed: workerData.seed,
    numRuns: 5,
    examples: [[workerData.seed, workerData.a, workerData.b]],
    endOnFailure: true,
  },
);
parentPort!.postMessage({ total, seeds });
